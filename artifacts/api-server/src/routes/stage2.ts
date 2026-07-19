import { Router, type IRouter } from "express";
import { CreateStage2RunBody } from "@workspace/api-zod";

const router: IRouter = Router();

// Stage 2 (dead-zone detection, candidate locations, node placement
// optimization) is not implemented yet. This endpoint exists so the
// frontend and the API contract already reflect the intended pipeline:
// Stage 2 consumes a Stage 1 run by id and never recomputes it.
router.post("/stage2/runs", (req, res): void => {
  const parsed = CreateStage2RunBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  res.status(501).json({
    error: "Stage 2 (node placement & optimization) is not implemented yet.",
  });
});

export default router;
