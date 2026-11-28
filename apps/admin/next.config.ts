import type { NextConfig } from "next"

const nextConfig: NextConfig = {
	output: "standalone",
	productionBrowserSourceMaps: true,
	experimental: {
		// proxy.ts buffers request bodies (10 MB by default); library uploads go up to 50 MB.
		proxyClientMaxBodySize: "55mb",
	},
}

export default nextConfig
