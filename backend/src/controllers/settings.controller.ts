import { Request, Response } from "express";
import {
  getDestinationSettings,
  saveDestinationCountry,
} from "../services/destination-country";
import { createSystemLog } from "../services/logging";
import { LogLevel } from "../types";

export async function getImporterSettings(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });
  const settings = await getDestinationSettings(userId);
  return res.json(settings);
}

export async function updateDestinationCountry(req: Request, res: Response) {
  const userId = (req as any).user?.id;
  if (!userId) return res.status(401).json({ error: "Not authenticated" });

  const { countryCode } = (req.body ?? {}) as { countryCode?: unknown };
  if (typeof countryCode !== "string" || !countryCode.trim()) {
    return res.status(400).json({ error: "Destination country code is required" });
  }

  const country = await saveDestinationCountry(userId, countryCode);
  if (!country) {
    return res.status(400).json({
      error: `Unsupported destination country: ${countryCode}`,
    });
  }

  await createSystemLog({
    userId,
    level: LogLevel.INFO,
    message: `Import destination country set to ${country.name} (${country.code})`,
    source: "settings",
    meta: { destinationCountry: country.code },
  });

  const settings = await getDestinationSettings(userId);
  return res.json(settings);
}
