import { z } from "zod";

export const studentSchema = z.object({
  registration_number: z.string().trim().min(2, "Registration number is required"),
  index_number: z.string().trim().optional().nullable(),
  full_name: z.string().trim().min(2, "Full name is required"),
  email: z.string().trim().email("Valid email address is required"),
  phone: z.string().trim().optional().nullable(),
  personal_email: z.string().trim().email("Invalid email").optional().or(z.literal("")).nullable(),
  department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  status: z.enum(["pending_verification", "active", "suspended", "graduated", "withdrawn"]),
  verification_status: z.enum(["unverified", "pending", "verified", "rejected"]).optional(),
  bio: z.string().max(1000).optional().default(""),
  address: z.string().max(500).optional().nullable(),
  emergency_contact: z.string().max(250).optional().nullable(),
});

export const announcementSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(200),
  content: z.string().trim().min(10, "Content must be at least 10 characters"),
  category: z.string().trim().min(2).default("general"),
  priority: z.enum(["normal", "important", "urgent"]).default("normal"),
  is_pinned: z.boolean().default(false),
  target_department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
});

export const eventSchema = z.object({
  title: z.string().trim().min(3, "Event title is required"),
  description: z.string().default(""),
  event_type: z.enum(["meeting", "workshop", "seminar", "social", "exam", "deadline"]),
  location: z.string().optional().nullable(),
  meeting_url: z.string().url("Must be a valid URL").optional().or(z.literal("")).nullable(),
  start_time: z.string().min(1, "Start time is required"),
  end_time: z.string().min(1, "End time is required"),
  capacity: z.coerce.number().int().positive().optional().nullable(),
  registration_required: z.boolean().default(false),
});

export const taskSchema = z.object({
  title: z.string().trim().min(3, "Task title is required"),
  description: z.string().default(""),
  module_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  due_date: z.string().optional().nullable(),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  max_score: z.coerce.number().positive().optional().nullable(),
  allow_submissions: z.boolean().default(true),
});

export const studentRequestSchema = z.object({
  request_type: z.enum(["verification", "transcript", "department_change", "leave", "general"]),
  subject: z.string().trim().min(3, "Subject is required").max(200),
  description: z.string().trim().min(10, "Please provide full details"),
});

export const departmentSchema = z.object({
  code: z.string().trim().min(2).max(16).toUpperCase(),
  name: z.string().trim().min(3).max(120),
  capacity: z.coerce.number().int().min(0),
  hod_name: z.string().trim().optional().nullable(),
  description: z.string().default(""),
});

export const moduleSchema = z.object({
  code: z.string().trim().min(2).max(20).toUpperCase(),
  title: z.string().trim().min(3).max(200),
  credits: z.coerce.number().positive().max(30),
  semester_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  department_id: z.string().uuid().optional().or(z.literal("")).nullable(),
  is_core: z.boolean().default(true),
  description: z.string().default(""),
});
