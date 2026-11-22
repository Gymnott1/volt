/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SERVER_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module 'virtual:asset-list' {
  /** Paths (relative to /assets/) of every file present in public/assets at build time. */
  const files: readonly string[];
  export default files;
}
