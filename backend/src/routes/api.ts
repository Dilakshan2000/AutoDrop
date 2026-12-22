import { Router, RequestHandler } from "express";
import * as authCtrl from "../controllers/auth.controller";
import * as prodCtrl from "../controllers/products.controller";
import * as settingsCtrl from "../controllers/settings.controller";
import { requireAuth } from "../middleware/auth";

const router = Router();

/**
 * Express 4 does not catch rejected promises from async handlers. Forward them
 * to the error middleware instead of letting them become unhandled rejections
 * that can terminate the process.
 */
const wrap =
  (handler: RequestHandler): RequestHandler =>
  (req, res, next) =>
    Promise.resolve(handler(req, res, next)).catch(next);

/* Auth - public */
router.post("/auth/register", wrap(authCtrl.register));
router.post("/auth/login", wrap(authCtrl.login));
router.post("/auth/logout", wrap(authCtrl.logout));
router.post("/auth/refresh", wrap(authCtrl.refresh));
router.get("/auth/me", wrap(authCtrl.me));

/* Auth - AliExpress OAuth */
router.post(
  "/auth/aliexpress/url",
  requireAuth,
  wrap(authCtrl.aliExpressAuthorizeUrl),
);
router.get("/auth/aliexpress/callback", wrap(authCtrl.aliExpressCallback));

/* AliExpress Connection Status - protected */
router.get(
  "/auth/aliexpress/status",
  requireAuth,
  wrap(authCtrl.getAliExpressStatus),
);
router.post(
  "/auth/aliexpress/refresh",
  requireAuth,
  wrap(authCtrl.refreshAliExpressToken),
);

/* API Settings - protected */
router.get("/settings/api", requireAuth, wrap(authCtrl.getApiConfig));
router.post("/settings/api", requireAuth, wrap(authCtrl.saveApiConfig));
router.post(
  "/settings/api/test",
  requireAuth,
  wrap(authCtrl.testApiConnection),
);

/* Importer settings - protected */
router.get(
  "/settings/importer",
  requireAuth,
  wrap(settingsCtrl.getImporterSettings),
);
router.put(
  "/settings/destination-country",
  requireAuth,
  wrap(settingsCtrl.updateDestinationCountry),
);

/* Products - protected */
router.post("/products/search", requireAuth, wrap(prodCtrl.searchProducts));
router.post("/products/import", requireAuth, wrap(prodCtrl.importProducts));
router.get("/products/jobs", requireAuth, wrap(prodCtrl.listImportJobs));
router.get("/products/jobs/:id", requireAuth, wrap(prodCtrl.getImportJob));
router.post(
  "/products/jobs/:id/cancel",
  requireAuth,
  wrap(prodCtrl.cancelImportJob),
);
// Batch delete routes must be registered before "/products/:id"
router.delete("/products/jobs", requireAuth, wrap(prodCtrl.deleteImportJobs));
router.delete(
  "/products/jobs/:id",
  requireAuth,
  wrap(prodCtrl.deleteImportJob),
);
router.post(
  "/products/dedupe",
  requireAuth,
  wrap(prodCtrl.removeDuplicateProducts),
);
router.get("/products", requireAuth, wrap(prodCtrl.getProducts));
router.get("/products/:id", requireAuth, wrap(prodCtrl.getProduct));
router.delete("/products/:id", requireAuth, wrap(prodCtrl.deleteProduct));
router.delete("/products", requireAuth, wrap(prodCtrl.deleteProducts));

/* CSV Export - protected */
router.post("/export/preview", requireAuth, wrap(prodCtrl.previewExport));
router.post("/export/jobs", requireAuth, wrap(prodCtrl.createCleanExportJob));
router.get(
  "/export/jobs/:id/download",
  requireAuth,
  wrap(prodCtrl.downloadCleanExportJob),
);
router.get("/export/jobs/:id", requireAuth, wrap(prodCtrl.getCleanExportJob));
router.post("/export", requireAuth, wrap(prodCtrl.exportProducts));
router.get("/export/logs", requireAuth, wrap(prodCtrl.getExportLogs));

/* Categories - protected */
router.get("/categories", requireAuth, wrap(prodCtrl.getCategories));

/* Dashboard - protected */
router.get("/dashboard/stats", requireAuth, wrap(prodCtrl.getDashboardStats));

/* System logs - protected */
router.get(
  "/logs",
  requireAuth,
  wrap(async (req, res) => {
    const userId = (req as any).user?.id;
    const { limit = 100, offset = 0, level, source } = req.query as any;
    const { getSystemLogs } = await import("../services/logging");
    const result = await getSystemLogs({
      userId,
      limit: Number(limit),
      offset: Number(offset),
      level,
      source,
    });
    return res.json(result);
  }),
);

export default router;
