const mongoose = require("mongoose");

const labourSessionSchema = new mongoose.Schema(
  {
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "Customer" }, // optional — which customer's job this labour was for
    estimateId: { type: mongoose.Schema.Types.ObjectId, ref: "Document" }, // set when materials were pulled from an estimate, so that estimate can be excluded from the picker once it's been used
    estimateNumber: { type: String, trim: true }, // EST-0412 — kept on the session so the Labour list can show it without loading estimates
    // "estimate" = materials moved for one of today's estimates; "misc" = a flat-amount job (truck unloading, shifting stock…).
    // Older sessions have no kind and read back as "estimate"; the Labour list tells them apart by workType / estimateId.
    kind: { type: String, enum: ["estimate", "misc"], default: "estimate" },
    workType: { type: String, trim: true, default: "" }, // misc only: "Truck unloading", "Shifting stock", "Godown cleaning" or "Other"
    date: { type: String, required: true, index: true }, // YYYY-MM-DD — the day this session's total counts toward
    time: { type: Date, required: true, default: Date.now }, // the actual clock time it was logged
    workers: { type: [String], default: [] },
    cementQty: { type: Number, default: 0 },
    sariaQty: { type: Number, default: 0 },
    baluQty: { type: Number, default: 0 },
    otherIncluded: { type: Boolean, default: false },
    otherAmount: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    note: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.model("LabourSession", labourSessionSchema);
