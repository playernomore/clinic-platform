// Vite env typing, declared here (not via vite/client) so the files also
// type-check from the parent repository's tsconfig.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_ROOT_DOMAIN?: string;
  readonly VITE_QRPH_IMAGE_URL?: string;
  readonly VITE_DEMO_MODE?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
declare module "*.css";
