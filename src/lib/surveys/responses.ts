import type { Json } from "@/types/supabase";

export interface SurveyQuestionItem {
  id: string;
  question_text: string;
  question_type: string;
  options: string[];
  is_required: boolean;
  sort_order: number;
}

export interface RawSurveyResponseRow {
  id: string;
  survey_id: string;
  question_id: string;
  respondent_id: string | null;
  answer: Json;
  submitted_at: string;
  updated_at: string;
}

export interface StudentIdentity {
  profile_id: string;
  registration_number: string | null;
  full_name: string;
}

export interface RespondentSubmission {
  entryKey: string;
  displayLabel: string;
  registrationNumber: string | null;
  fullName: string | null;
  submittedAt: string;
  updatedAt: string;
  answeredCount: number;
  totalQuestions: number;
  answersByQuestionId: Record<string, Json>;
}

export interface QuestionStatistics {
  questionId: string;
  questionText: string;
  questionType: string;
  responseCount: number;
  optionCounts: Array<{ option: string; count: number; percentage: number }>;
  ratingAverage: number | null;
}

export function formatSurveyAnswer(questionType: string, answer: Json | undefined): string {
  if (answer === undefined || answer === null) {
    return "Not answered";
  }

  if (questionType === "multiple_choice") {
    if (Array.isArray(answer)) {
      const items = answer.map((v) => String(v).trim()).filter(Boolean);
      return items.length > 0 ? items.join(", ") : "Not answered";
    }
    return String(answer);
  }

  if (questionType === "rating") {
    const num = typeof answer === "number" ? answer : Number(answer);
    return Number.isFinite(num) ? `${num} / 5` : String(answer);
  }

  if (typeof answer === "string") {
    return answer.trim() || "Not answered";
  }

  return JSON.stringify(answer);
}

export function buildRespondentSubmissions(params: {
  isAnonymous: boolean;
  questions: SurveyQuestionItem[];
  responses: RawSurveyResponseRow[];
  identitiesByProfileId: Map<string, StudentIdentity>;
}): RespondentSubmission[] {
  const { isAnonymous, questions, responses, identitiesByProfileId } = params;
  const totalQuestions = questions.length;
  const grouped = new Map<string, RawSurveyResponseRow[]>();

  for (const row of responses) {
    // Group by respondent_id when present; null respondent_id rows stay isolated
    const key = row.respondent_id ? `user:${row.respondent_id}` : `anon-row:${row.id}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.push(row);
    } else {
      grouped.set(key, [row]);
    }
  }

  const submissions: RespondentSubmission[] = [];
  let anonIndex = 1;

  for (const [entryKey, rows] of grouped.entries()) {
    const answersByQuestionId: Record<string, Json> = {};
    let earliestSubmitted = rows[0].submitted_at;
    let latestUpdated = rows[0].updated_at ?? rows[0].submitted_at;

    for (const r of rows) {
      answersByQuestionId[r.question_id] = r.answer;
      if (r.submitted_at < earliestSubmitted) earliestSubmitted = r.submitted_at;
      const upd = r.updated_at ?? r.submitted_at;
      if (upd > latestUpdated) latestUpdated = upd;
    }

    const answeredCount = questions.filter((q) =>
      Object.prototype.hasOwnProperty.call(answersByQuestionId, q.id)
    ).length;

    if (isAnonymous) {
      const currentIdx = anonIndex;
      const label = `Anonymous #${currentIdx}`;
      anonIndex += 1;
      submissions.push({
        entryKey: `anon-${currentIdx}`,
        displayLabel: label,
        registrationNumber: null,
        fullName: null,
        submittedAt: earliestSubmitted,
        updatedAt: latestUpdated,
        answeredCount,
        totalQuestions,
        answersByQuestionId,
      });
    } else {
      const profileId = rows[0].respondent_id;
      const identity = profileId ? identitiesByProfileId.get(profileId) : undefined;
      submissions.push({
        entryKey,
        displayLabel: identity?.full_name ?? "Registered User",
        registrationNumber: identity?.registration_number ?? null,
        fullName: identity?.full_name ?? "Registered User",
        submittedAt: earliestSubmitted,
        updatedAt: latestUpdated,
        answeredCount,
        totalQuestions,
        answersByQuestionId,
      });
    }
  }

  return submissions;
}

export function computeSurveyStatistics(
  questions: SurveyQuestionItem[],
  responses: RawSurveyResponseRow[]
): QuestionStatistics[] {
  const sorted = [...questions].sort((a, b) => a.sort_order - b.sort_order);

  return sorted.map((q) => {
    const qResponses = responses.filter((r) => r.question_id === q.id);
    const responseCount = qResponses.length;

    if (q.question_type === "single_choice" || q.question_type === "multiple_choice") {
      const counts = new Map<string, number>();
      for (const opt of Array.isArray(q.options) ? q.options : []) {
        counts.set(opt, 0);
      }

      for (const r of qResponses) {
        if (q.question_type === "multiple_choice" && Array.isArray(r.answer)) {
          for (const item of r.answer) {
            const key = String(item);
            counts.set(key, (counts.get(key) ?? 0) + 1);
          }
        } else if (r.answer !== null && r.answer !== undefined) {
          const key = typeof r.answer === "string" ? r.answer : String(r.answer);
          counts.set(key, (counts.get(key) ?? 0) + 1);
        }
      }

      const optionCounts = Array.from(counts.entries()).map(([option, count]) => ({
        option,
        count,
        percentage: responseCount > 0 ? Math.round((count / responseCount) * 100) : 0,
      }));

      return {
        questionId: q.id,
        questionText: q.question_text,
        questionType: q.question_type,
        responseCount,
        optionCounts,
        ratingAverage: null,
      };
    }

    if (q.question_type === "rating") {
      const nums = qResponses
        .map((r) => (typeof r.answer === "number" ? r.answer : Number(r.answer)))
        .filter((n) => Number.isFinite(n));
      const ratingAverage =
        nums.length > 0
          ? Math.round((nums.reduce((acc, n) => acc + n, 0) / nums.length) * 100) / 100
          : null;

      return {
        questionId: q.id,
        questionText: q.question_text,
        questionType: q.question_type,
        responseCount,
        optionCounts: [],
        ratingAverage,
      };
    }

    // Text questions: return responseCount only (no misleading distribution or average)
    return {
      questionId: q.id,
      questionText: q.question_text,
      questionType: q.question_type,
      responseCount,
      optionCounts: [],
      ratingAverage: null,
    };
  });
}
