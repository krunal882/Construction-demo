import { Schema, model, type InferSchemaType } from "mongoose";

const phaseSchema = new Schema(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: "Organization",
      required: true,
    },
    projectId: { type: Schema.Types.ObjectId, ref: "Project", required: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: "", maxlength: 2000 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    order: { type: Number, required: true, min: 0, max: 10000 },
  },
  { timestamps: true, versionKey: false },
);

phaseSchema.index({ organizationId: 1, projectId: 1, order: 1, _id: 1 });
export type PhaseFields = InferSchemaType<typeof phaseSchema>;
export const Phase = model("Phase", phaseSchema);
