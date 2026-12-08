import { z } from "zod";
import { MARKING_SCHEMAS } from "@/lib/progress/marking-schemas";

/** Phase 4 Zod schemas for admin CRUD endpoints. Centralized here so the
 *  agent's tool definitions and the route handlers stay in lockstep. */

export const CreateUserSchema = z.object({
  role: z.enum(["admin", "teacher"]),
  first_name: z.string().min(1).max(100),
  last_name: z.string().min(1).max(100),
  email: z.string().email().max(254),
  phone: z.string().max(50).optional(),
});
export type CreateUserInput = z.infer<typeof CreateUserSchema>;

export const CreateStudentSchema = z.object({
  first_name: z.string().min(1).max(100),
  last_name: z.string().min(1).max(100),
  middle_name: z.string().max(100).optional(),
  preferred_name: z.string().max(100).optional(),
  admission_number: z.string().max(100).optional(),
  birth_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  nicknames: z.array(z.string().max(100)).max(10).default([]),
  notes: z.string().max(2000).optional(),
  sex: z.string().max(50).optional(),
  state: z.string().max(100).optional(),
  country: z.string().max(100).optional(),
  school_attended: z.string().max(300).optional(),
  health_info: z.string().max(4000).optional(),
  religion: z.string().max(100).optional(),
  parent_marital_status: z.string().max(100).optional(),
  hospital: z.string().max(300).optional(),
  place_of_worship: z.string().max(300).optional(),
  house: z.string().max(100).optional(),
  academic_term: z.string().max(100).optional(),
  academic_year: z.string().max(100).optional(),
  term_status_changed: z.string().max(100).optional(),
  student_status: z.string().max(100).optional(),
  year_status_changed: z.string().max(100).optional(),
  /** When set, creates an active primary enrollment in this classroom. */
  classroom_id: z.string().uuid().optional(),
});
export type CreateStudentInput = z.infer<typeof CreateStudentSchema>;

export const UpdateStudentSchema = z.object({
  studentId: z.string().uuid(),
  fields: CreateStudentSchema.partial(),
});

/** Editable child fields used by the roster and child-detail editor. */
export const PatchStudentSchema = z
  .object({
    first_name: z.string().min(1).max(100).optional(),
    last_name: z.string().min(1).max(100).optional(),
    middle_name: z.string().max(100).nullable().optional(),
    preferred_name: z.string().max(100).nullable().optional(),
    admission_number: z.string().max(100).nullable().optional(),
    birth_date: z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.null()]).optional(),
    sex: z.string().max(50).nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
    state: z.string().max(100).nullable().optional(),
    country: z.string().max(100).nullable().optional(),
    school_attended: z.string().max(300).nullable().optional(),
    health_info: z.string().max(4000).nullable().optional(),
    religion: z.string().max(100).nullable().optional(),
    parent_marital_status: z.string().max(100).nullable().optional(),
    hospital: z.string().max(300).nullable().optional(),
    place_of_worship: z.string().max(300).nullable().optional(),
    house: z.string().max(100).nullable().optional(),
    academic_term: z.string().max(100).nullable().optional(),
    academic_year: z.string().max(100).nullable().optional(),
    term_status_changed: z.string().max(100).nullable().optional(),
    student_status: z.string().max(100).nullable().optional(),
    year_status_changed: z.string().max(100).nullable().optional(),
  })
  .refine((fields) => Object.values(fields).some((value) => value !== undefined), {
    message: "Provide at least one field to update",
  });

/** Raw guardian fields (LLM extraction / JSON schema). Use `CreateGuardianSchema` on POST. */
export const CreateGuardianBaseSchema = z.object({
  first_name: z.string().max(100).optional(),
  last_name: z.string().max(100).optional(),
  email: z.string().max(254).optional(),
  phone: z.string().max(50).optional(),
  alternative_phone: z.string().max(50).optional(),
  contact_address: z.string().max(500).optional(),
  preferred_contact_method: z.enum(["email", "phone", "either"]).default("either"),
});

export const CreateGuardianSchema = CreateGuardianBaseSchema.transform((v) => ({
  first_name: (v.first_name ?? "").trim(),
  last_name: (v.last_name ?? "").trim(),
  email: (v.email ?? "").trim() || undefined,
  phone: (v.phone ?? "").trim() || undefined,
  alternative_phone: (v.alternative_phone ?? "").trim() || undefined,
  contact_address: (v.contact_address ?? "").trim() || undefined,
  preferred_contact_method: v.preferred_contact_method,
})).superRefine((v, ctx) => {
  const hasEmail = Boolean(v.email);
  const emailOk = hasEmail ? z.string().email().safeParse(v.email).success : false;
  if (hasEmail && !emailOk) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Invalid email address",
      path: ["email"],
    });
    return;
  }
  const hasBothNames = v.first_name.length > 0 && v.last_name.length > 0;
  if (!emailOk && !hasBothNames) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Provide a valid email or both first and last name",
      path: ["email"],
    });
  }
});
export type CreateGuardianInput = z.infer<typeof CreateGuardianSchema>;

/** Guardian records must remain usable contact records after an edit. */
export const UpdateGuardianSchema = CreateGuardianSchema;
export type UpdateGuardianInput = z.infer<typeof UpdateGuardianSchema>;

export const ProgressProgramSchema = z.enum(["montessori", "iep", "speech", "sen"]);

export const CreateClassroomSchema = z.object({
  name: z.string().min(1).max(200),
  code: z.string().max(20).optional(),
  curriculum_id: z.string().uuid().optional(),
  /** Programs the classroom unlocks. Defaults to ['montessori'] when omitted. */
  program_types: z.array(ProgressProgramSchema).min(1).max(5).optional(),
});

/** Patch name, program_types, curriculum_id, ui_hidden, or any combination. At least one field required. */
export const PatchClassroomSchema = z
  .object({
    classroom_id: z.string().uuid(),
    name: z.string().min(1).max(200).optional(),
    program_types: z.array(ProgressProgramSchema).min(1).max(5).optional(),
    curriculum_id: z.union([z.string().uuid(), z.null()]).optional(),
    ui_hidden: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.name === undefined &&
      data.program_types === undefined &&
      data.curriculum_id === undefined &&
      data.ui_hidden === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide name, program_types, curriculum_id, and/or ui_hidden",
      });
    }
  });
export type PatchClassroomInput = z.infer<typeof PatchClassroomSchema>;

export const SetTeacherUiHiddenSchema = z.object({
  teacher_user_id: z.string().uuid(),
  ui_hidden: z.boolean(),
});
export type SetTeacherUiHiddenInput = z.infer<typeof SetTeacherUiHiddenSchema>;

export const CreateCurriculumSchema = z.object({
  name: z.string().trim().min(1).max(200),
  framework: z.string().max(100).default("montessori"),
  description: z.string().max(2000).optional(),
  term_id: z.string().uuid().nullable().optional(),
});

/** Toggle whether a curriculum is available (classroom pickers, teacher sync). */
export const SetCurriculumActiveSchema = z.object({
  curriculum_id: z.string().uuid(),
  is_active: z.boolean(),
});

/** Rename a curriculum. Names are unique per school. */
export const SetCurriculumNameSchema = z.object({
  curriculum_id: z.string().uuid(),
  name: z.string().trim().min(1).max(200),
});

/** Assign a curriculum to a term in the same school, or remove its assignment. */
export const SetCurriculumTermSchema = z.object({
  curriculum_id: z.string().uuid(),
  term_id: z.string().uuid().nullable(),
});

export const CreateCurriculumSubjectSchema = z.object({
  curriculum_id: z.string().uuid(),
  name: z.string().trim().min(1).max(200),
  sort_order: z.number().int().min(0).max(10000),
});

export const CreateCurriculumTopicSchema = z.object({
  curriculum_id: z.string().uuid(),
  subject_id: z.string().uuid(),
  name: z.string().trim().min(1).max(200),
  sort_order: z.number().int().min(0).max(10000),
});

export const SetTopicMarkingSchemaSchema = z.object({
  topic_id: z.string().uuid(),
  marking_schema: z.enum(MARKING_SCHEMAS),
});

export const CreateCurriculumSubtopicSchema = z.object({
  topic_id: z.string().uuid(),
  name: z.string().trim().min(1).max(200),
  sort_order: z.number().int().min(0).max(10000),
  aliases: z.array(z.string().max(200)).max(20).default([]),
});

const CurriculumItemNameSchema = z.string().trim().min(1).max(200);
const CurriculumItemIdsSchema = z
  .array(z.string().uuid())
  .min(1)
  .max(10000)
  .superRefine((ids, ctx) => {
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Items must be unique" });
    }
  });

export const UpdateCurriculumSubjectSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("rename"),
    subject_id: z.string().uuid(),
    name: CurriculumItemNameSchema,
  }),
  z.object({
    action: z.literal("reorder"),
    curriculum_id: z.string().uuid(),
    subject_ids: CurriculumItemIdsSchema,
  }),
]);

export const UpdateCurriculumTopicSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("rename"),
    topic_id: z.string().uuid(),
    name: CurriculumItemNameSchema,
  }),
  z.object({
    action: z.literal("reorder"),
    subject_id: z.string().uuid(),
    topic_ids: CurriculumItemIdsSchema,
  }),
]);

export const UpdateCurriculumSubtopicSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("rename"),
    subtopic_id: z.string().uuid(),
    name: CurriculumItemNameSchema,
  }),
  z.object({
    action: z.literal("reorder"),
    topic_id: z.string().uuid(),
    subtopic_ids: CurriculumItemIdsSchema,
  }),
]);

export const DuplicateCurriculumSchema = z.object({
  curriculum_id: z.string().uuid(),
  name: CurriculumItemNameSchema,
});

export const AssignTeacherSchema = z.object({
  teacher_user_id: z.string().uuid(),
  classroom_id: z.string().uuid(),
  classroom_role: z.enum(["lead", "support", "assistant"]).default("support"),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const UnassignTeacherSchema = z.object({
  assignment_id: z.string().uuid(),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const TransferStudentSchema = z.object({
  student_id: z.string().uuid(),
  new_classroom_id: z.string().uuid(),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const ArchiveStudentSchema = z.object({
  student_id: z.string().uuid(),
  reason: z.string().max(500),
});

export const LinkGuardianSchema = z.object({
  student_id: z.string().uuid(),
  guardian_id: z.string().uuid(),
  relationship: z.enum(["mother", "father", "guardian", "other"]).default("guardian"),
  is_primary_contact: z.boolean().default(false),
  receives_reports: z.boolean().default(true),
});

export const PatchStudentGuardianSchema = LinkGuardianSchema;

export const UnlinkGuardianSchema = z.object({
  student_id: z.string().uuid(),
  guardian_id: z.string().uuid(),
});

export const RenameSubtopicSchema = z.object({
  subtopic_id: z.string().uuid(),
  new_name: z.string().min(1).max(200),
});

export const ArchiveSubtopicSchema = z.object({
  subtopic_id: z.string().uuid(),
});

export const RenameTopicSchema = z.object({
  topic_id: z.string().uuid(),
  new_name: z.string().min(1).max(200),
});

export const AssignCurriculumSchema = z.object({
  classroom_id: z.string().uuid(),
  curriculum_id: z.string().uuid(),
});

export const EnrollStudentSchema = z.object({
  student_id: z.string().uuid(),
  classroom_id: z.string().uuid(),
  start_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
});

/** Ends a child's active enrollment in one classroom without archiving the child. */
export const EndStudentEnrollmentSchema = z.object({
  student_id: z.string().uuid(),
  classroom_id: z.string().uuid(),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const GroupColorSchema = z.enum(["terracotta", "sage", "butter", "blue", "clay"]);

export const CreateClassroomGroupSchema = z.object({
  classroom_id: z.string().uuid(),
  name: z.string().min(1).max(60),
  color: GroupColorSchema.default("terracotta"),
});

export const UpdateClassroomGroupSchema = z
  .object({
    group_id: z.string().uuid(),
    name: z.string().min(1).max(60).optional(),
    color: GroupColorSchema.optional(),
    sort_order: z.number().int().min(0).max(10000).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.name === undefined && data.color === undefined && data.sort_order === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide name, color, and/or sort_order",
      });
    }
  });

export const DeleteClassroomGroupSchema = z.object({
  group_id: z.string().uuid(),
});

/** Assign a child to a group within a classroom. `group_id: null` clears it. */
export const SetStudentGroupSchema = z.object({
  classroom_id: z.string().uuid(),
  student_id: z.string().uuid(),
  group_id: z.union([z.string().uuid(), z.null()]),
});

export const ImportRosterSchema = z.object({
  csv_data: z.string().min(1).max(1_000_000),
  classroom_id: z.string().uuid(),
  dry_run: z.boolean().default(true),
});

export const ImportCurriculumSchema = z.object({
  csv_data: z.string().min(1).max(1_000_000),
  curriculum_id: z.string().uuid(),
  dry_run: z.boolean().default(true),
});

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const CreateSchoolTermSchema = z
  .object({
    name: z.string().min(1).max(120),
    start_date: dateString,
    end_date: dateString,
    sort_order: z.number().int().min(0).max(10000).optional(),
    session: z.string().trim().max(40).nullable().optional(),
    school_days: z.number().int().min(1).max(366).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.end_date < data.start_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "End date must be on or after start date",
        path: ["end_date"],
      });
    }
  });

export const UpdateSchoolTermSchema = z
  .object({
    term_id: z.string().uuid(),
    name: z.string().min(1).max(120).optional(),
    start_date: dateString.optional(),
    end_date: dateString.optional(),
    sort_order: z.number().int().min(0).max(10000).optional(),
    session: z.string().trim().max(40).nullable().optional(),
    school_days: z.number().int().min(1).max(366).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.name === undefined &&
      data.start_date === undefined &&
      data.end_date === undefined &&
      data.sort_order === undefined &&
      data.session === undefined &&
      data.school_days === undefined
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Provide at least one field to update",
      });
    }
    if (data.start_date && data.end_date && data.end_date < data.start_date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "End date must be on or after start date",
        path: ["end_date"],
      });
    }
  });

export const DeleteSchoolTermSchema = z.object({
  term_id: z.string().uuid(),
});
