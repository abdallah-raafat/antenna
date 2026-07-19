import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import path from "path";
import { fileURLToPath } from "url";
import router from "./routes";
import { logger } from "./lib/logger";
import { PlatformError } from "./platform/database";
import { scheduleDataMaintenance } from "./platform/maintenance";

const app: Express = express();
app.set("trust proxy", 1);
scheduleDataMaintenance();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.disable("x-powered-by");
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
});
app.use((req, res, next) => cors({
  credentials: true,
  origin(origin, callback) {
    const configured = process.env.PUBLIC_APP_URL;
    const sameOrigin = `${req.protocol}://${req.get("host")}`;
    if (!origin || process.env.NODE_ENV !== "production" || origin === configured || origin === sameOrigin) callback(null, true);
    else callback(new Error("Cross-origin request rejected"));
  },
})(req, res, next));
app.use(express.json({ limit: "3mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

app.use("/api", (error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (error instanceof PlatformError) {
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
    return;
  }
  logger.error({ error }, "Unhandled API error");
  res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong." } });
});

// In production the API is the single public web process. Serve the Vite
// build from the sibling frontend artifact so the UI and API share one origin.
if (process.env.NODE_ENV === "production") {
  const apiRoot = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
  );
  const frontendDist = path.resolve(apiRoot, "../wifi-sim/dist/public");

  app.use(express.static(frontendDist));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api")) {
      next();
      return;
    }

    res.sendFile(path.join(frontendDist, "index.html"), (error) => {
      if (error) next(error);
    });
  });
}

export default app;
