import mongoose, { Schema, Document, Model } from "mongoose";

export interface IShift extends Document {
  shiftId: string;
  name: string;
  start: string; // HH:mm
  end: string; // HH:mm
  breakMinutes: number;
  graceMinutes: number;
  weeklyOffs: string[];
  minFullDayHours: number;
  minHalfDayHours: number;
  overtimeEligible: boolean;
  branches: string[];
  overnight: boolean;
  updatedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ShiftSchema = new Schema<IShift>(
  {
    shiftId: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    start: { type: String, required: true, default: "10:00" },
    end: { type: String, required: true, default: "18:30" },
    breakMinutes: { type: Number, default: 60 },
    graceMinutes: { type: Number, default: 10 },
    weeklyOffs: { type: [String], default: ["Sunday"] },
    minFullDayHours: { type: Number, default: 8.5 },
    minHalfDayHours: { type: Number, default: 4 },
    overtimeEligible: { type: Boolean, default: false },
    branches: {
      type: [String],
      default: ["Hyderabad", "Warangal", "Vijayawada", "Visakhapatnam"],
    },
    overnight: { type: Boolean, default: false },
    updatedBy: { type: String },
  },
  { timestamps: true, strict: false }
);

export const ShiftModel: Model<IShift> =
  mongoose.models.Shift || mongoose.model<IShift>("Shift", ShiftSchema, "shifts");
