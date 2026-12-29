/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_DESK_URL?: string;
  readonly VITE_APP?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
