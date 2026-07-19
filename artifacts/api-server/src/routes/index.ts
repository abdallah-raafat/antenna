import { Router, type IRouter } from "express";
import healthRouter from "./health";
import stage0Router from "./stage0";
import stage1Router from "./stage1";
import stage2Router from "./stage2";
import stage3Router from "./stage3";
import platformRouter from "../platform/routes";
import { requirePlan, requireSession, sessionFrom } from "../platform/security";
import { query } from "../platform/database";

const router: IRouter = Router();

router.use(healthRouter);
router.use("/platform", platformRouter);
for (const [stage, plan] of [["/stage0", null], ["/stage1", null], ["/stage2", "basic"], ["/stage3", "pro"]] as const) {
  router.use(stage, requireSession, ...(plan ? [requirePlan(plan)] : []), (_req, res, next) => {
    const session = sessionFrom(res);
    res.on("finish", () => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        void query(`INSERT INTO activity_history(owner_id,action,entity_type,summary,metadata)
          VALUES($1,'simulation_run','simulation',$2,$3::jsonb)`, [session.uid, `Completed ${stage.slice(1)} simulation operation`, JSON.stringify({ stage })]).catch(() => undefined);
      }
    });
    next();
  });
}
router.use(stage0Router);
router.use(stage1Router);
router.use(stage2Router);
router.use(stage3Router);

export default router;
