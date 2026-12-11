import { z } from "zod";

export const packerPhoneSchema = z.object({
  phone: z.string().trim().optional(),
});

export type PackerPhoneInput = z.infer<typeof packerPhoneSchema>;

export const packerDetailsSchema = z.object({
  name: z.string().trim().min(1, "Packer name is required").max(80, "Name is too long"),
  phone: z.string().trim().optional(),
  /** Super Admin only — ignored unless it changes. */
  balanceAdjustment: z.number().int("Enter a whole number").optional(),
});

export type PackerDetailsInput = z.infer<typeof packerDetailsSchema>;

export const packerSmsSchema = z.object({
  message: z.string().trim().min(1, "Enter a message").max(1000, "Message is too long (max 1000 characters)"),
});

export type PackerSmsInput = z.infer<typeof packerSmsSchema>;
