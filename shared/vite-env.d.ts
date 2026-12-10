/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_APP_URL?: string;
  readonly VITE_ADMIN_URL?: string;
  readonly VITE_STANDALONE_USER?: string;
  readonly VITE_STANDALONE_ADMIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
