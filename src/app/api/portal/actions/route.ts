import { NextResponse } from "next/server";
import { z } from "zod";
import { recordAuditLog } from "@/lib/audit";
import {
  getPortalActor,
  getPortalModuleState,
  hasPortalAdminBypass,
  isDepartmentTargetMatch,
  isPortalContentVisible,
  type PortalActor,
} from "@/lib/auth/portal-auth";
import { getPortalPolicy } from "@/lib/settings";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  checkRateLimit,
  createRateLimitResponse,
  getClientIp,
} from "@/lib/security/rate-limit";
import type { Json } from "@/types/supabase";

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

const portalActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("rsvp_event"),
      eventId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("cancel_event"),
      eventId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("submit_task"),
      taskId: z.string().uuid(),
      submissionUrl: z.string().trim().max(1000).nullable().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("submit_request"),
      requestType: z.enum([
        "general",
        "verification",
        "transcript",
        "department_change",
        "leave",
      ]),
      subject: z.string().trim().min(1).max(200),
      description: z.string().trim().min(1).max(2000),
    })
    .strict(),
  z
    .object({
      action: z.literal("mark_notification_read"),
      notificationId: z.string().uuid(),
    })
    .strict(),
  z
    .object({
      action: z.literal("mark_all_notifications_read"),
      notificationIds: z.array(z.string().uuid()).min(1).max(200),
    })
    .strict(),
  z
    .object({
      action: z.literal("replace_department_preferences"),
      cycleId: z.string().uuid(),
      departmentIds: z.array(z.string().uuid()).min(1).max(10),
    })
    .strict(),
  z
    .object({
      action: z.literal("submit_survey"),
      surveyId: z.string().uuid(),
      answers: z
        .array(
          z
            .object({
              question_id: z.string().uuid(),
              answer: z.union([
                z.string().max(4000),
                z.number().finite(),
                z.array(z.string().max(500)).max(50),
              ]),
            })
            .strict()
        )
        .min(1)
        .max(100),
    })
    .strict(),
]);

function noStoreJson(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

function actorAuditFields(actor: PortalActor) {
  return {
    actorId: actor.authSource === "supabase" ? actor.userId : null,
    actorType: (actor.authSource === "student_session" ? "student" : "admin") as
      | "student"
      | "admin",
    studentActorId: actor.studentId,
  };
}

export async function POST(request: Request) {
  const actor = await getPortalActor();
  if (!actor) {
    return noStoreJson({ error: "Unauthorized" }, 401);
  }

  const ip = getClientIp(request);
  const userAgent = request.headers.get("user-agent")?.slice(0, 512) ?? null;

  const rateLimit = checkRateLimit(`portal-actions:${actor.userId}:${ip}`, {
    limit: 60,
    windowMs: 60_000,
  });
  if (!rateLimit.allowed) {
    return createRateLimitResponse(rateLimit, "Too many portal requests. Please slow down.");
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return noStoreJson({ error: "Invalid request payload." }, 400);
  }

  const parsed = portalActionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return noStoreJson({ error: "Invalid action payload." }, 400);
  }

  const portalPolicy = await getPortalPolicy();
  const adminBypass = hasPortalAdminBypass(actor);

  if (portalPolicy.portal_maintenance_mode && !adminBypass) {
    return noStoreJson({ error: "Student portal is currently under maintenance." }, 503);
  }

  const data = parsed.data;
  const admin = createAdminClient();

  try {
    // Module availability & read-only enforcement
    const moduleMap = {
      rsvp_event: "events",
      cancel_event: "events",
      submit_task: "tasks",
      submit_request: "requests",
      mark_notification_read: "notifications",
      mark_all_notifications_read: "notifications",
      replace_department_preferences: "department_selection",
      submit_survey: "surveys",
    } as const;

    const moduleState = getPortalModuleState(portalPolicy, moduleMap[data.action]);
    if (!adminBypass) {
      if (moduleState.isHidden || moduleState.isMaintenance) {
        return noStoreJson(
          { error: "This portal section is currently unavailable." },
          moduleState.isMaintenance ? 503 : 403
        );
      }
      if (
        moduleState.isReadOnly &&
        data.action !== "mark_notification_read" &&
        data.action !== "mark_all_notifications_read"
      ) {
        return noStoreJson(
          { error: "This portal section is currently in read-only mode." },
          403
        );
      }
    }

    // 1. Event RSVP / Cancel
    if (data.action === "rsvp_event" || data.action === "cancel_event") {
      if (!actor.studentId) {
        return noStoreJson({ error: "Student profile required to RSVP." }, 403);
      }

      const { data: ev, error: evErr } = await admin
        .from("events")
        .select("id, visibility_status, status, target_department_id, capacity")
        .eq("id", data.eventId)
        .maybeSingle();

      if (evErr) {
        console.error("[portal/actions] Failed to load event:", evErr.message);
        return noStoreJson({ error: "Failed to process event registration." }, 500);
      }
      if (!ev) {
        return noStoreJson({ error: "Event not found." }, 404);
      }
      if (!isPortalContentVisible(ev, actor)) {
        return noStoreJson({ error: "You do not have access to this event." }, 403);
      }
      if (ev.status !== "upcoming" && ev.status !== "ongoing") {
        return noStoreJson({ error: "Registration is closed for this event." }, 409);
      }

      if (data.action === "rsvp_event" && ev.capacity !== null) {
        const { count, error: countErr } = await admin
          .from("event_registrations")
          .select("*", { count: "exact", head: true })
          .eq("event_id", ev.id)
          .eq("status", "registered")
          .neq("student_id", actor.studentId);

        if (countErr) {
          console.error("[portal/actions] Failed to check event capacity:", countErr.message);
          return noStoreJson({ error: "Failed to verify event capacity." }, 500);
        }
        if ((count ?? 0) >= ev.capacity) {
          return noStoreJson({ error: "Event capacity has been reached." }, 409);
        }
      }

      const nextStatus = data.action === "cancel_event" ? "cancelled" : "registered";
      const { error: upsertErr } = await admin.from("event_registrations").upsert(
        {
          event_id: ev.id,
          student_id: actor.studentId,
          status: nextStatus,
        },
        { onConflict: "event_id,student_id" }
      );

      if (upsertErr) {
        console.error("[portal/actions] Event registration error:", upsertErr.message);
        return noStoreJson({ error: "Could not update event registration." }, 500);
      }

      await recordAuditLog({
        ...actorAuditFields(actor),
        action: "EVENT_RSVP",
        category: "portal",
        status: "success",
        entityType: "event_registration",
        entityId: ev.id,
        newValues: { status: nextStatus },
        ipAddress: ip,
        userAgent,
      });

      return noStoreJson({ ok: true, status: nextStatus });
    }

    // 2. Task Submission
    if (data.action === "submit_task") {
      if (!actor.studentId) {
        return noStoreJson({ error: "Student record required to submit tasks." }, 403);
      }

      const trimmedUrl = data.submissionUrl?.trim() || "";
      if (trimmedUrl && !isValidHttpUrl(trimmedUrl)) {
        return noStoreJson(
          { error: "Please enter a valid http:// or https:// submission link." },
          400
        );
      }

      const { data: task, error: taskErr } = await admin
        .from("tasks")
        .select("id, allow_submissions, visibility_status, target_department_id")
        .eq("id", data.taskId)
        .maybeSingle();

      if (taskErr) {
        console.error("[portal/actions] Failed to load task:", taskErr.message);
        return noStoreJson({ error: "Failed to submit task." }, 500);
      }
      if (!task) {
        return noStoreJson({ error: "Task not found." }, 404);
      }
      if (!isPortalContentVisible(task, actor)) {
        return noStoreJson({ error: "You do not have access to this task." }, 403);
      }
      if (!task.allow_submissions) {
        return noStoreJson({ error: "Submissions are disabled for this task." }, 403);
      }

      const { data: existingSub, error: existingErr } = await admin
        .from("task_submissions")
        .select("id, status")
        .eq("task_id", task.id)
        .eq("student_id", actor.studentId)
        .maybeSingle();

      if (existingErr) {
        console.error("[portal/actions] Failed to check submission:", existingErr.message);
        return noStoreJson({ error: "Failed to check existing submission." }, 500);
      }
      if (existingSub?.status === "graded") {
        return noStoreJson(
          { error: "This submission has already been graded and cannot be modified." },
          409
        );
      }

      const { error: subErr } = await admin.from("task_submissions").upsert(
        {
          task_id: task.id,
          student_id: actor.studentId,
          submission_url: trimmedUrl || null,
          status: "submitted",
        },
        { onConflict: "task_id,student_id" }
      );

      if (subErr) {
        console.error("[portal/actions] Task submission error:", subErr.message);
        return noStoreJson({ error: "Could not submit task." }, 500);
      }

      await recordAuditLog({
        ...actorAuditFields(actor),
        action: "TASK_SUBMIT",
        category: "portal",
        status: "success",
        entityType: "task_submission",
        entityId: task.id,
        newValues: { has_url: Boolean(trimmedUrl) },
        ipAddress: ip,
        userAgent,
      });

      return noStoreJson({ ok: true });
    }

    // 3. Submit Student Request
    if (data.action === "submit_request") {
      if (!actor.studentId) {
        return noStoreJson({ error: "Student profile required to submit requests." }, 403);
      }

      const { data: inserted, error: insertErr } = await admin
        .from("student_requests")
        .insert({
          student_id: actor.studentId,
          request_type: data.requestType,
          subject: data.subject,
          description: data.description,
        })
        .select("id")
        .single();

      if (insertErr || !inserted) {
        console.error("[portal/actions] Student request insert error:", insertErr?.message);
        return noStoreJson({ error: "Could not submit request." }, 500);
      }

      await recordAuditLog({
        ...actorAuditFields(actor),
        action: "STUDENT_REQUEST_SUBMIT",
        category: "portal",
        status: "success",
        entityType: "student_request",
        entityId: inserted.id,
        newValues: { request_type: data.requestType, subject: data.subject },
        ipAddress: ip,
        userAgent,
      });

      return noStoreJson({ ok: true, id: inserted.id }, 201);
    }

    // 4. Mark Notification Read
    if (data.action === "mark_notification_read") {
      if (!actor.profileId) {
        return noStoreJson({ error: "No notification inbox linked to this session." }, 400);
      }

      const { error: updErr } = await admin
        .from("notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("id", data.notificationId)
        .eq("recipient_id", actor.profileId);

      if (updErr) {
        console.error("[portal/actions] Mark notification read error:", updErr.message);
        return noStoreJson({ error: "Could not mark notification as read." }, 500);
      }

      return noStoreJson({ ok: true });
    }

    // 5. Mark All Notifications Read
    if (data.action === "mark_all_notifications_read") {
      if (!actor.profileId) {
        return noStoreJson({ error: "No notification inbox linked to this session." }, 400);
      }

      const { error: updErr } = await admin
        .from("notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .in("id", data.notificationIds)
        .eq("recipient_id", actor.profileId);

      if (updErr) {
        console.error("[portal/actions] Mark all notifications read error:", updErr.message);
        return noStoreJson({ error: "Could not mark notifications as read." }, 500);
      }

      return noStoreJson({ ok: true });
    }

    // 6. Replace Department Preferences
    if (data.action === "replace_department_preferences") {
      if (!actor.studentId) {
        return noStoreJson(
          { error: "Student profile required to submit department preferences." },
          403
        );
      }

      if (new Set(data.departmentIds).size !== data.departmentIds.length) {
        return noStoreJson(
          { error: "Duplicate department selections are not allowed." },
          400
        );
      }

      const [{ data: cycle, error: cycleErr }, { data: validDepts, error: deptErr }] =
        await Promise.all([
          admin
            .from("department_selection_cycles")
            .select("id, status, submission_deadline")
            .eq("id", data.cycleId)
            .maybeSingle(),
          admin
            .from("departments")
            .select("id")
            .in("id", data.departmentIds)
            .eq("is_active", true),
        ]);

      if (cycleErr || deptErr) {
        console.error(
          "[portal/actions] Failed to verify department cycle:",
          cycleErr?.message ?? deptErr?.message
        );
        return noStoreJson({ error: "Failed to save department preferences." }, 500);
      }

      if (!cycle) {
        return noStoreJson({ error: "Department selection cycle not found." }, 404);
      }

      if (cycle.status !== "open" || Date.parse(cycle.submission_deadline) <= Date.now()) {
        return noStoreJson(
          { error: "This department selection cycle is closed or past its deadline." },
          409
        );
      }

      if ((validDepts ?? []).length !== data.departmentIds.length) {
        return noStoreJson(
          { error: "One or more selected departments are inactive or invalid." },
          400
        );
      }

      const { error: delErr } = await admin
        .from("department_preferences")
        .delete()
        .eq("cycle_id", cycle.id)
        .eq("student_id", actor.studentId);

      if (delErr) {
        console.error("[portal/actions] Failed to clear old preferences:", delErr.message);
        return noStoreJson({ error: "Failed to update department preferences." }, 500);
      }

      const insertRows = data.departmentIds.map((deptId, idx) => ({
        cycle_id: cycle.id,
        student_id: actor.studentId!,
        department_id: deptId,
        preference_rank: idx + 1,
      }));

      const { error: insErr } = await admin
        .from("department_preferences")
        .insert(insertRows);

      if (insErr) {
        console.error("[portal/actions] Failed to insert preferences:", insErr.message);
        return noStoreJson({ error: "Failed to save department preferences." }, 500);
      }

      await recordAuditLog({
        ...actorAuditFields(actor),
        action: "DEPARTMENT_PREFERENCES_SAVED",
        category: "portal",
        status: "success",
        entityType: "department_preference",
        entityId: cycle.id,
        newValues: { count: data.departmentIds.length },
        ipAddress: ip,
        userAgent,
      });

      return noStoreJson({ ok: true });
    }

    // 7. Submit Survey
    if (data.action === "submit_survey") {
      const [{ data: survey, error: surveyErr }, { data: questions, error: qErr }] =
        await Promise.all([
          admin
            .from("surveys")
            .select(
              "id, status, closes_at, is_anonymous, allow_response_editing, editable_by_roles, target_department_id"
            )
            .eq("id", data.surveyId)
            .maybeSingle(),
          admin
            .from("survey_questions")
            .select("id, question_type, is_required, options")
            .eq("survey_id", data.surveyId),
        ]);

      if (surveyErr || qErr) {
        console.error(
          "[portal/actions] Failed to load survey:",
          surveyErr?.message ?? qErr?.message
        );
        return noStoreJson({ error: "Failed to submit survey response." }, 500);
      }

      if (!survey) {
        return noStoreJson({ error: "Survey not found." }, 404);
      }
      if (!isDepartmentTargetMatch(survey.target_department_id, actor.departmentId, adminBypass)) {
        return noStoreJson({ error: "You do not have access to this survey." }, 403);
      }
      if (
        survey.status !== "active" ||
        (survey.closes_at && Date.parse(survey.closes_at) <= Date.now())
      ) {
        return noStoreJson(
          { error: "This survey is closed or no longer accepting responses." },
          409
        );
      }

      const questionById = new Map((questions ?? []).map((q) => [q.id, q]));
      const seenQuestions = new Set<string>();

      for (const entry of data.answers) {
        const question = questionById.get(entry.question_id);
        if (!question) {
          return noStoreJson({ error: "Invalid survey question submitted." }, 400);
        }
        if (seenQuestions.has(entry.question_id)) {
          return noStoreJson({ error: "Duplicate question answers are not allowed." }, 400);
        }
        seenQuestions.add(entry.question_id);

        if (question.question_type === "rating") {
          const score = Number(entry.answer);
          if (!Number.isFinite(score) || score < 1 || score > 5) {
            return noStoreJson({ error: "Rating answers must be between 1 and 5." }, 400);
          }
        } else if (question.question_type === "single_choice") {
          if (
            typeof entry.answer !== "string" ||
            !Array.isArray(question.options) ||
            !question.options.includes(entry.answer)
          ) {
            return noStoreJson({ error: "Invalid answer for this survey question." }, 400);
          }
        } else if (question.question_type === "multiple_choice") {
          if (
            !Array.isArray(entry.answer) ||
            entry.answer.length === 0 ||
            !Array.isArray(question.options) ||
            entry.answer.some((answer) => !question.options.includes(answer))
          ) {
            return noStoreJson({ error: "Invalid answer for this survey question." }, 400);
          }
        }
      }

      for (const q of questions ?? []) {
        if (q.is_required !== false && !seenQuestions.has(q.id)) {
          return noStoreJson({ error: "Please answer all required survey questions." }, 400);
        }
      }

      let isUpdate = false;
      if (actor.profileId) {
        const { data: existingSubmission } = await admin
          .from("survey_submissions")
          .select("id")
          .eq("survey_id", survey.id)
          .eq("respondent_id", actor.profileId)
          .maybeSingle();

        if (existingSubmission) {
          const editableRoles = Array.isArray(survey.editable_by_roles)
            ? survey.editable_by_roles
            : [];
          const roleAllowed = actor.roles.some((r) => editableRoles.includes(r));
          if (survey.is_anonymous || !survey.allow_response_editing || !roleAllowed) {
            return noStoreJson(
              { error: "Response already submitted and editing is not permitted." },
              403
            );
          }
          isUpdate = true;
        } else {
          const { error: subInsertErr } = await admin
            .from("survey_submissions")
            .insert({ survey_id: survey.id, respondent_id: actor.profileId });

          if (subInsertErr) {
            console.error("[portal/actions] survey_submissions insert error:", subInsertErr.message);
            return noStoreJson({ error: "Failed to record survey participation." }, 500);
          }
        }
      }

      if (survey.is_anonymous) {
        const anonRows = data.answers.map((a) => ({
          survey_id: survey.id,
          question_id: a.question_id,
          respondent_id: null,
          answer: a.answer as Json,
        }));
        const { error: insertErr } = await admin.from("survey_responses").insert(anonRows);
        if (insertErr) {
          console.error("[portal/actions] Anonymous survey response error:", insertErr.message);
          return noStoreJson({ error: "Failed to save survey response." }, 500);
        }

        // Preserve strict anonymity: never attach studentActorId/actorId to anonymous survey logs
        await recordAuditLog({
          actorType: "system",
          actorId: null,
          studentActorId: null,
          action: "SURVEY_SUBMIT",
          category: "portal",
          status: "success",
          entityType: "survey",
          entityId: survey.id,
          metadata: { anonymous: true },
          ipAddress: null,
          userAgent: null,
        });
      } else if (actor.profileId) {
        if (isUpdate) {
          for (const a of data.answers) {
            const { error: upsertErr } = await admin.from("survey_responses").upsert(
              {
                survey_id: survey.id,
                question_id: a.question_id,
                respondent_id: actor.profileId,
                answer: a.answer as Json,
              },
              { onConflict: "survey_id,question_id,respondent_id" }
            );
            if (upsertErr) {
              console.error("[portal/actions] Survey update error:", upsertErr.message);
              return noStoreJson({ error: "Failed to update survey response." }, 500);
            }
          }
        } else {
          const rows = data.answers.map((a) => ({
            survey_id: survey.id,
            question_id: a.question_id,
            respondent_id: actor.profileId,
            answer: a.answer as Json,
          }));
          const { error: insertErr } = await admin.from("survey_responses").insert(rows);
          if (insertErr) {
            console.error("[portal/actions] Survey insert error:", insertErr.message);
            return noStoreJson({ error: "Failed to save survey response." }, 500);
          }
        }

        await recordAuditLog({
          ...actorAuditFields(actor),
          action: "SURVEY_SUBMIT",
          category: "portal",
          status: "success",
          entityType: "survey",
          entityId: survey.id,
          metadata: { anonymous: false, is_update: isUpdate },
          ipAddress: ip,
          userAgent,
        });
      } else {
        // Non-anonymous survey submitted by a pre-imported student_session without profileId
        const rows = data.answers.map((a) => ({
          survey_id: survey.id,
          question_id: a.question_id,
          respondent_id: null,
          answer: a.answer as Json,
        }));
        const { error: insertErr } = await admin.from("survey_responses").insert(rows);
        if (insertErr) {
          console.error("[portal/actions] Survey insert error:", insertErr.message);
          return noStoreJson({ error: "Failed to save survey response." }, 500);
        }

        await recordAuditLog({
          ...actorAuditFields(actor),
          action: "SURVEY_SUBMIT",
          category: "portal",
          status: "success",
          entityType: "survey",
          entityId: survey.id,
          metadata: { anonymous: false, session_only: true },
          ipAddress: ip,
          userAgent,
        });
      }

      return noStoreJson({ ok: true, isUpdate });
    }

    return noStoreJson({ error: "Unsupported portal action." }, 400);
  } catch (err) {
    console.error(
      "[portal/actions] Unexpected error:",
      err instanceof Error ? err.message : "Unknown error"
    );
    return noStoreJson({ error: "Failed to process portal action." }, 500);
  }
}
