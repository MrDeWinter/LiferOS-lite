/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_LIVEBLOCKS_PUBLIC_KEY?: string;
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** The public GitHub repository (owner/name) the desktop app and LiferCompanion are released from. */
  readonly VITE_LIFEROS_RELEASES?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module 'virtual:gev-shell-html' {
  const html: string;
  export default html;
}
