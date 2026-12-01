const LabourSession = require("../models/LabourSession");
const Document = require("../models/Document");
const Item = require("../models/Item");
const { estimateMaterials, loggedAgainst, overLogMessage } = require("../utils/labourEstimate");

// fixed per-unit rates — not user-editable per session (unlike "Other")
const RATES = { cement: 4, saria: 20, balu: 5 };

function computeTotal(v) {
  const cement = Number(v.cementQty || 0) * RATES.cement;
  const saria = Number(v.sariaQty || 0) * RATES.saria;
  const balu = Number(v.baluQty || 0) * RATES.balu;
  const other = v.otherIncluded ? Number(v.otherAmount || 0) : 0;
  return cement + saria + balu + other;
}

module.exports = {
  list: async (req, res, next) => {
    try {
      const { from, to } = req.query;
      const filter = { owner: req.userId };
      if (from && to) filter.date = { $gte: from, $lte: to };
      const sessions = await LabourSession.find(filter).sort({ time: -1 });
      res.json(sessions);
    } catch (err) {
      next(err);
    }
  },

  create: async (req, res, next) => {
    try {
      const v = req.body;
      const kind = v.kind === "misc" ? "misc" : "estimate";

      // A miscellaneous session is a flat amount for a job (truck unloading, shifting stock…): no
      // estimate, no per-unit materials. It is stored through the existing "Other" fields, so every
      // total and report that already reads those keeps working.
      if (kind === "misc") {
        v.estimateId = undefined;
        v.cementQty = 0;
        v.sariaQty = 0;
        v.baluQty = 0;
        v.otherIncluded = true;
      }

      const total = computeTotal(v);
      if (!(total > 0)) return res.status(400).json({ message: "A session needs an amount greater than zero." });

      // Logging against an estimate: it must be one of this owner's live estimates, and the session
      // may not take more cement/saria than the earlier sessions on it have left. This is what stops
      // an estimate being paid twice, whichever device the second session comes from.
      let estimateNumber;
      if (kind === "estimate" && v.estimateId) {
        const doc = await Document.findOne({ _id: v.estimateId, owner: req.userId, type: "estimate" }).lean();
        if (!doc || doc.deleted) return res.status(404).json({ message: "That estimate no longer exists." });
        estimateNumber = doc.number;
        const itemIds = [...new Set((doc.lines || []).map((l) => String(l.itemId)).filter(Boolean))];
        const items = await Item.find({ _id: { $in: itemIds }, owner: req.userId }).select("category").lean();
        const categoryById = Object.fromEntries(items.map((it) => [String(it._id), it.category]));
        const earlier = await LabourSession.find({ owner: req.userId, estimateId: doc._id }).select("cementQty sariaQty").lean();
        const problem = overLogMessage(estimateMaterials(doc, (id) => categoryById[id]), loggedAgainst(earlier), v);
        if (problem) return res.status(409).json({ message: problem });
      }

      const session = await LabourSession.create({
        owner: req.userId,
        kind,
        workType: kind === "misc" ? String(v.workType || "").trim() : "",
        customerId: v.customerId || undefined,
        estimateId: v.estimateId || undefined,
        estimateNumber,
        date: v.date || new Date().toISOString().slice(0, 10),
        time: v.time ? new Date(v.time) : new Date(),
        workers: Array.isArray(v.workers) ? v.workers.filter(Boolean) : [],
        cementQty: Number(v.cementQty || 0),
        sariaQty: Number(v.sariaQty || 0),
        baluQty: Number(v.baluQty || 0),
        otherIncluded: !!v.otherIncluded,
        otherAmount: v.otherIncluded ? Number(v.otherAmount || 0) : 0,
        total,
        note: (v.note || "").trim(),
      });
      res.status(201).json(session);
    } catch (err) {
      next(err);
    }
  },

  remove: async (req, res, next) => {
    try {
      const doc = await LabourSession.findOneAndDelete({ _id: req.params.id, owner: req.userId });
      if (!doc) return res.status(404).json({ message: "Not found" });
      res.json({ message: "Deleted", id: req.params.id });
    } catch (err) {
      next(err);
    }
  },

  workers: async (req, res, next) => {
    try {
      const names = await LabourSession.distinct("workers", { owner: req.userId });
      res.json(names.filter(Boolean).sort());
    } catch (err) {
      next(err);
    }
  },
};
