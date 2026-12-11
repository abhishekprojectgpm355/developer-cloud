import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const isProd = process.env.PLATFORM_RELEASE_MODE === 'production';
  if (!isProd) {
    return {
      rules: [{ userAgent: '*', disallow: '/' }],
    };
  }
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/services', '/templates', '/pricing', '/docs', '/status', '/support', '/legal'],
        disallow: ['/dashboard/', '/admin/', '/api/'],
      },
    ],
  };
}
