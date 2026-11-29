export const FAMILY_EMAIL_PATH = "/api/v1/family-email";
export const FAMILY_EMAIL_MAX_RECIPIENTS = 100;
export const FAMILY_EMAIL_MAX_SUBJECT = 150;
export const FAMILY_EMAIL_MAX_BODY = 5000;

export type FamilyEmailClassroom = {
  id: string;
  name: string;
  children: { id: string; name: string; canEmail: boolean }[];
};

export type FamilyEmailSelection = { classroomId: string; studentId: string };
