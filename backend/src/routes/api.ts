import { Router } from "express";
import * as authCtrl from "../controllers/auth.controller";
import * as prodCtrl from "../controllers/products.controller";
import { requireAuth } from "../middleware/auth";

const router = Router();

/* Auth - public */
router.post("/auth/register", authCtrl.register);
router.post("/auth/login", authCtrl.login);
router.post("/auth/logout", authCtrl.logout);
router.post("/auth/refresh", authCtrl.refresh);
router.get("/auth/me", authCtrl.me);

/* Auth - AliExpress OAuth */
router.post("/auth/aliexpress/url", requireAuth, authCtrl.aliExpressAuthorizeUrl);
router.get("/auth/aliexpress/callback", authCtrl.aliExpressCallback);

/* API Settings - protected */
router.get("/settings/api", requireAuth, authCtrl.getApiConfig);
router.post("/settings/api", requireAuth, authCtrl.saveApiConfig);
router.post("/settings/api/test", requireAuth, authCtrl.testApiConnection);

/* Products - protected */
router.post("/products/search", requireAuth, prodCtrl.searchProducts);
router.post("/products/import", requireAuth, prodCtrl.importProducts);
router.get("/products/jobs", requireAuth, prodCtrl.listImportJobs);
router.get("/products/jobs/:id", requireAuth, prodCtrl.getImportJob);
router.post("/products/jobs/:id/cancel", requireAuth, prodCtrl.cancelImportJob);
router.get("/products", requireAuth, prodCtrl.getProducts);
router.get("/products/:id", requireAuth, prodCtrl.getProduct);
router.delete("/products/:id", requireAuth, prodCtrl.deleteProduct);
router.delete("/products", requireAuth, prodCtrl.deleteProducts);

/* CSV Export - protected */
router.post("/export/preview", requireAuth, prodCtrl.previewExport);
router.post("/export", requireAuth, prodCtrl.exportProducts);
router.get("/export/logs", requireAuth, prodCtrl.getExportLogs);

/* Categories - protected */
router.get("/categories", requireAuth, prodCtrl.getCategories);

/* Dashboard - protected */
router.get("/dashboard/stats", requireAuth, prodCtrl.getDashboardStats);

/* System logs - protected */
router.get("/logs", requireAuth, async (req, res) => {
  const userId = (req as any).user?.id;
  const { limit = 100, offset = 0, level, source } = req.query as any;
  const { getSystemLogs } = await import("../services/logging");
  const result = await getSystemLogs({ userId, limit: Number(limit), offset: Number(offset), level, source });
  return res.json(result);
});

export default router;
