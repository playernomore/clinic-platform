"use client";

import { createContext, useContext, type ReactNode } from "react";

import { requestImageUploadAction, saveSiteAction } from "@/app/app/settings/site/actions";
import type { ImageUploadTarget, SettingsResult } from "@/lib/settings/data";

/**
 * The server actions behind the website editor. The owner's Settings > Site
 * uses the defaults; the Control Panel passes actions bound to one clinic that
 * check for VELTY staff and write an admin.* audit row instead.
 */
export type SiteEditorActions = {
  save: (draft: unknown) => Promise<SettingsResult>;
  requestImageUpload: (file: { size: number; type: string }) => Promise<ImageUploadTarget>;
};

const OWNER_ACTIONS: SiteEditorActions = { save: saveSiteAction, requestImageUpload: requestImageUploadAction };

const SiteActionsContext = createContext<SiteEditorActions>(OWNER_ACTIONS);

export function SiteActionsProvider({ actions, children }: { actions?: SiteEditorActions; children: ReactNode }) {
  return <SiteActionsContext.Provider value={actions ?? OWNER_ACTIONS}>{children}</SiteActionsContext.Provider>;
}

export function useSiteActions(): SiteEditorActions {
  return useContext(SiteActionsContext);
}
