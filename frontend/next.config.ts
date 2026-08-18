import path from "path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname),
  serverExternalPackages: ["unpdf"],
  transpilePackages: ["pdfjs-dist"],
};

export default nextConfig;
