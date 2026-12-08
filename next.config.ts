import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Cloudinary como único origen de imágenes (más espacio gratuito que R2).
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "xjalihfqzitkxlskxyih.supabase.co" },
    ],
  },
  experimental: {
    // Server Actions: límite de tamaño para subidas de imágenes desde el admin.
    serverActions: { bodySizeLimit: "8mb" },
  },
  // Fuera de los buscadores (ver app/robots.ts). La cabecera cubre también lo
  // que no es HTML (imágenes OG, feed, archivos de /public).
  // El calendario es ahora la cronología: la ruta vieja lleva a /timeline (con su ?anio=).
  async redirects() {
    return [{ source: "/timeline/calendario", destination: "/timeline", permanent: true }];
  },
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }];
  },
};

export default nextConfig;
