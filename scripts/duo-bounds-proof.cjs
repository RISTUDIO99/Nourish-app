/* Non-shipping browser fixture: actual Today + actual shared panes.
 * No Clerk/network identity, no app authentication bypass, no member storage.
 * Run: node scripts/duo-bounds-proof.cjs from the mobile directory. */
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const { chromium, expect } = require('@playwright/test');
const esbuild = require(require.resolve('esbuild', { paths: [path.dirname(require.resolve('tsx/package.json'))] }));
const mobile = path.resolve(__dirname, '..');
const out = path.resolve(mobile, '../../generated-artifacts/nourish-phase-c');
const mocks = {
  '@clerk/expo': "export const useUser=()=>({user:{firstName:'Layout proof'}});",
  '@/lib/revenuecat': "export const useSubscription=()=>({access:{isPremium:true,isFounderDiamond:false}});",
  '@/lib/trial': "export const useTrial=()=>({isActive:false,daysRemaining:0}); export const trialCountdownCopy=()=>'';",
  '@/context/ContentFeedContext': "export const useContentFeed=()=>({featuredMeals:[]});",
  'expo-router': "export const router={push(){}}; export const useLocalSearchParams=()=>({});",
  'expo-haptics': "export const ImpactFeedbackStyle={Light:'light'}; export async function impactAsync(){}",
  '@react-native-async-storage/async-storage': "export default {async getItem(){return null},async setItem(){}};",
  'react-native-safe-area-context': "export const useSafeAreaInsets=()=>({top:0,left:0,right:0,bottom:0});",
  '@expo/vector-icons': "import React from 'react'; import {Text} from 'react-native'; export const Feather=()=>React.createElement(Text,{'aria-hidden':true},'·');",
  'expo-linear-gradient': "import React from 'react'; import {View} from 'react-native'; export const LinearGradient=({colors,locations,style,...rest})=>React.createElement(View,{...rest,style:[style,{backgroundImage:'linear-gradient(180deg,'+colors.map((c,i)=>c+' '+((locations?.[i]??i/(colors.length-1))*100)+'%').join(',')+')'}]});",
};
async function main() {
  await fs.mkdir(out, { recursive: true });
  await esbuild.build({
    absWorkingDir: mobile, entryPoints: [path.join(__dirname, 'duo-bounds-proof.fixture.jsx')],
    bundle: true, platform: 'browser', format: 'iife', outfile: path.join(out, 'proof.js'),
    jsx: 'automatic', tsconfig: path.join(mobile, 'tsconfig.json'),
    resolveExtensions: ['.web.tsx', '.web.ts', '.web.jsx', '.web.js', '.tsx', '.ts', '.jsx', '.js', '.json'],
    define: { __DEV__: 'true', 'process.env.NODE_ENV': '"development"' },
    alias: { 'react-native': require.resolve('react-native-web'), react: path.dirname(require.resolve('react/package.json')), 'react-dom': path.dirname(require.resolve('react-dom/package.json')) },
    loader: { '.webp': 'file', '.png': 'file', '.jpg': 'file' },
    plugins: [{ name: 'isolated-services', setup(build) {
      build.onResolve({ filter: /.*/ }, args => Object.hasOwn(mocks, args.path)
        ? { path: args.path, namespace: 'proof-services' } : undefined);
      build.onLoad({ filter: /.*/, namespace: 'proof-services' }, args =>
        ({ contents: mocks[args.path], loader: 'js', resolveDir: mobile }));
    } }],
  });
  await fs.writeFile(path.join(out, 'index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body,#root{height:100%;margin:0}#root{display:flex;flex-direction:column}*{box-sizing:border-box}</style></head><body><div id="root"></div><script src="/proof.js"></script></body></html>');
  const server = http.createServer(async (req, res) => {
    const file = new URL(req.url, 'http://localhost').pathname;
    const type = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.webp') ? 'image/webp'
      : file.endsWith('.png') ? 'image/png' : file.endsWith('.jpg') ? 'image/jpeg' : 'text/html';
    try {
      const data = await fs.readFile(path.join(out, file === '/' ? 'index.html' : path.basename(file)));
      res.writeHead(200, { 'Content-Type': type }); res.end(data);
    } catch { res.writeHead(404); res.end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const url = `http://127.0.0.1:${server.address().port}`;
  const report = { context: 'Isolated services; actual Today, hook and pane components; NOT authenticated/device acceptance', walks: [] };
  try {
    await page.goto(url);
    const primary = page.getByTestId('today-primary-pane');
    const secondary = page.getByTestId('today-secondary-pane');
    await expect(page.getByText('Good morning', { exact: false })).toBeVisible();
    await page.evaluate(() => { window.initialHomeCard = document.querySelector('[data-testid^="home-card-"]'); });
    for (const width of [390, 820, 1024, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect(async () => {
        const [a, b] = await Promise.all([primary.boundingBox(), secondary.boundingBox()]);
        assert.ok(a && b);
        if (width >= 820) assert.ok(b.x >= a.x + a.width + 23);
        else assert.ok(b.y >= a.y + a.height - 1);
        assert.ok(b.x + b.width <= width + 1);
      }).toPass({ timeout: 5000 });
      assert.equal(await page.evaluate(() => window.initialHomeCard === document.querySelector('[data-testid^="home-card-"]')), true);
      const screenshot = `today-fixture-${width}.jpg`;
      await page.screenshot({ path: path.join(out, screenshot), fullPage: false });
      report.walks.push({ surface: 'actual Today with isolated services', width, composition: width >= 820 ? 'two-pane' : 'single-column', sameHeaderNode: true, screenshot });
    }
    await page.goto(`${url}/?surface=panes`);
    const input = page.getByRole('textbox', { name: 'Proof draft' });
    await input.fill('Half-entered nourishing plan…');
    for (const width of [390, 820, 1024, 390]) {
      await page.setViewportSize({ width, height: 700 });
      await expect(input).toBeVisible();
      await expect(input).toHaveValue('Half-entered nourishing plan…');
      await expect(async () => {
        const a = page.getByTestId('workspace-primary-pane');
        if (width >= 820) await expect(a).toBeVisible();
        else await expect(a).toBeHidden();
      }).toPass({ timeout: 5000 });
      report.walks.push({ surface: 'actual shared workspace panes', width, draftValuePreserved: true });
    }
    await page.getByRole('button', { name: 'Back to proof list' }).click();
    await expect(input).toBeHidden();
    await page.getByRole('button', { name: 'Open proof draft' }).click();
    await expect(input).toHaveValue('Half-entered nourishing plan…');
    assert.equal(await page.evaluate(() => window.proofMounts), 1);
    assert.equal(await page.evaluate(() => window.proofUnmounts || 0), 0);
    await page.screenshot({ path: path.join(out, 'draft-preserved-390.jpg') });
    await page.goto(`${url}/?surface=unchanged`);
    await page.setViewportSize({ width: 1024, height: 844 });
    await expect(async () => {
      const a = await page.getByTestId('today-primary-pane').boundingBox();
      const b = await page.getByTestId('today-secondary-pane').boundingBox();
      assert.ok(a && b && b.y >= a.y + a.height);
    }).toPass({ timeout: 5000 });
    report.disabledComposition = 'PASS: stays stacked at wide bounds';
    assert.deepEqual(errors, []);
    report.draftMounts = 1; report.draftUnmounts = 0; report.pageErrors = errors; report.result = 'PASS';
    await fs.writeFile(path.join(out, 'browser-proof.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report, null, 2));
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
