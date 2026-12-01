// Builds and deploys the staging Worker (white-elephant-jam-staging), never production.
//
// With the Cloudflare Vite plugin the environment is chosen at BUILD time (CLOUDFLARE_ENV), and
// `wrangler deploy` then reads the config the build left in dist/. It ignores `--env` entirely:
// after a normal (production) build, `wrangler deploy --env staging` deploys to PRODUCTION. So this
// script builds for staging itself, then refuses to deploy unless the build's config is staging's.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const STAGING = 'white-elephant-jam-staging';
const run = (cmd, env = {}) => execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...env } });

run('npm run typecheck');
run('npx vite build', { CLOUDFLARE_ENV: 'staging' });

const redirect = JSON.parse(readFileSync('.wrangler/deploy/config.json', 'utf8'));
const configPath = path.resolve('.wrangler/deploy', redirect.configPath);
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const routes = [...(config.routes ?? []), ...(config.route ? [config.route] : [])];
if (config.name !== STAGING || routes.length > 0 || config.workers_dev !== true) {
    console.error(`Refusing to deploy: the build's config (${configPath}) is "${config.name}" with routes ${JSON.stringify(routes)}, not ${STAGING} on workers.dev only.`);
    process.exit(1);
}
console.log(`Deploying ${STAGING} (workers.dev only) from ${configPath}`);
run(`npx wrangler deploy ${process.argv.slice(2).join(' ')}`);
