import type { NextConfig } from "next";

/**
 * Static export for GitHub Pages. The deploy workflow sets NEXT_PUBLIC_BASE_PATH
 * (e.g. "/spectrometer"); locally it is empty so the app runs at "/".
 */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const nextConfig: NextConfig = {
  output: "export",
  basePath,
  trailingSlash: true,
  reactCompiler: true,
  reactStrictMode: true,
  images: { unoptimized: true },
};

export default nextConfig;
