import { z } from "zod";

export const BULK_EDIT_MAX = 50;
export const BULK_TAG_MAX = 10;

const dateString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
  .refine((val) => !isNaN(new Date(val).getTime()), { message: "Invalid date" })
  .refine(
    (val) => {
      const today = new Date();
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      return val <= todayStr;
    },
    { message: "Date cannot be in the future" }
  );

const tagIds = z.array(z.string().min(1)).min(1).max(BULK_TAG_MAX);

export const bulkEditSchema = z.object({
  kind: z.enum(["expense", "income", "transfer"]),
  ids: z
    .array(z.string().min(1))
    .min(1, "Select at least one transaction")
    .max(BULK_EDIT_MAX, `You can select up to ${BULK_EDIT_MAX}`)
    .refine((ids) => new Set(ids).size === ids.length, { message: "Duplicate ids" }),
  action: z.discriminatedUnion("type", [
    z.object({ type: z.literal("addTags"), tagIds }),
    z.object({ type: z.literal("removeTags"), tagIds }),
    z.object({
      type: z.literal("setCategory"),
      categoryId: z.string().min(1),
      subcategoryId: z.string().nullable().optional(),
    }),
    z.object({ type: z.literal("setDate"), date: dateString }),
  ]),
});

export type BulkEditInput = z.infer<typeof bulkEditSchema>;
export type BulkEditKind = BulkEditInput["kind"];
