import { Router, type IRouter } from "express";
import { CreateStage3RunBody } from "@workspace/api-zod";

const router: IRouter = Router();

// Stage 3 (budget-constrained node selection) is not implemented yet. This
// endpoint exists so the API contract already reflects the intended
// pipeline: Stage 3 consumes a Stage 2 run by id and never recomputes
// Stage 1 or Stage 2.
router.post("/stage3/runs", (req, res): void => {
  const parsed = CreateStage3RunBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  res.status(501).json({
    error: "Stage 3 (budget optimization) is not implemented yet.",
  });
});

export default router;
