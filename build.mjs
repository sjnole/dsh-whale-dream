import {readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const root=dirname(fileURLToPath(import.meta.url));
let esbuild;
try {esbuild=await import('esbuild');}
catch(error){if(process.env.WD_ESBUILD_MODULE)esbuild=await import(process.env.WD_ESBUILD_MODULE);else throw error;}
const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
let base=await readFile(join(root,'lib/client-base.js'),'utf8');
// Always compile the editable modules. Prior snapshots embedded a second,
// stale copy of these features inside client-base.js.
const attachments=await esbuild.build({
  entryPoints:[join(root,'lib/whale-attachment-features.js')],
  bundle:true,format:'iife',globalName:'whaleAttachmentFeatures',platform:'browser',
  target:['chrome110','safari16.4'],external:['react','react-dom','@deepseek-ai/dsh-client-ui-primitives'],write:false,
});
const attachmentAnchor='/* whale-attachment-features:build */';
if(base.split(attachmentAnchor).length!==2) throw Error('Attachment bundle anchor missing or ambiguous.');
base=base.replace(attachmentAnchor,()=>attachments.outputFiles[0].text);
const anchor='  setSettingsComponent(Settings);\n  apply(ctx);';
if(base.split(anchor).length!==2)throw Error('Client integration anchor is missing or ambiguous.');
base=base.replace(anchor,anchor+'\n  let profileRuntime;\n  try { profileRuntime = WDProfile.installProfile(ctx, { ...import_react, createElement:whaleAttachmentFeatures.hintedElement }, { storage }); }\n  catch (error) { console.error("[whale-dream] profile integration failed:", error); }\n  let communityRuntime;\n  try { communityRuntime = WDCommunity.installCommunity(ctx, { ...import_react, createElement:whaleAttachmentFeatures.hintedElement }, { language: attachmentLanguage(), ui:whaleAttachmentFeatures }); }\n  catch (error) { console.error("[whale-dream] community integration failed:", error); }\n  try { if (typeof window === "object" && window.__WD_PROFILE__) window.__WD_PROFILE__.Select = Select; }\n  catch (error) { console.error("[whale-dream] select bridge failed:", error); }');
base=base.replace('    profilesController.dispose();','    communityRuntime?.dispose();\n    profileRuntime?.dispose();\n    profilesController.dispose();');
base=base.replace(/var version = "\d+\.\d+\.\d+";/,'var version = '+JSON.stringify(pkg.version)+';');
base=base.replace('return { version, ocean: activeBackground?.diagnostics?.() ?? null };','return { version, ocean: activeBackground?.diagnostics?.() ?? null, profile: window.__WD_PROFILE_DIAGNOSTICS__?.() ?? null };');
const compiled=await esbuild.build({entryPoints:[join(root,'lib/profile/client-runtime.js')],bundle:true,format:'iife',globalName:'WDProfile',platform:'browser',target:['chrome110','safari16.4'],write:false,legalComments:'inline',minify:true});
const community=await esbuild.build({entryPoints:[join(root,'lib/community/client-runtime.jsx')],bundle:true,format:'iife',globalName:'WDCommunity',platform:'browser',target:['chrome110','safari16.4'],write:false,legalComments:'inline',minify:true,loader:{'.jsx':'jsx','.css':'text','.gif':'dataurl'},jsxFactory:'h',jsxFragment:'Fragment'});
const orb=await esbuild.build({entryPoints:[join(root,'lib/orb/entry.js')],bundle:true,format:'cjs',platform:'browser',target:['chrome110','safari16.4'],external:['react','react/jsx-runtime'],write:false,legalComments:'inline',minify:true,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const orbCode='/* Whale Dream AI orbs — thinking-orbs 0.3.2 (MIT, Jakub Antalik); orbkit (MIT runtime; SHDR shaders by XorDev, non-commercial with attribution) */\nvar WDOrb=(function(require){var module={exports:{}};var exports=module.exports;\n'+orb.outputFiles[0].text+'\nreturn module.exports;})(require);\n';
// Shared readers must return before loading any desktop-only dependencies.
const factoryAnchor='/* whale-dream:desktop-orb */';
if(base.split(factoryAnchor).length!==2)throw Error('Client module factory anchor is missing or ambiguous.');
base=base.replace(factoryAnchor,()=>orbCode);
const minifiedBase=await esbuild.transform(base,{minifyWhitespace:true,minifySyntax:true,minifyIdentifiers:false,legalComments:'inline',target:['chrome110','safari16.4']});
const code='/* Whale Dream community integration '+pkg.version+' — rebuild with npm run build. */\n'+community.outputFiles[0].text+'\n/* Whale Dream profile integration '+pkg.version+' — rebuild with npm run build. */\n'+compiled.outputFiles[0].text+'\n'+minifiedBase.code;
await writeFile(join(root,'lib/client.js'),code);
console.log('Built dsh-whale-dream '+pkg.version+' with 38 profile themes and the community planet.');
