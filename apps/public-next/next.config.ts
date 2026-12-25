import type { NextConfig } from "next"

const nextConfig: NextConfig = {
	output: "standalone",
	productionBrowserSourceMaps: true,
	images: {
		remotePatterns: [
			{
				protocol: "https",
				hostname: "bhmc.s3.amazonaws.com",
				pathname: "/media/**",
			},
		],
	},
}

export default nextConfig
