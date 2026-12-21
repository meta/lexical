/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

import fs from 'node:fs';
import path from 'node:path';

import {writeLlmsFiles} from './llms.mjs';
import {MARKDOWN_NAMESPACE, relativeMarkdownPath} from './markdownPath.mjs';

const SITE_ALIAS = '@site';

function stripFrontMatter(raw) {
  return raw.replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

/**
 * Drop the leading block of MDX `import`/`export` statements (and blank lines)
 * that appear before the first piece of real content. Only the leading block is
 * removed so `import`/`export` lines inside code fences are left untouched.
 */
function stripLeadingMdxStatements(body) {
  const lines = body.split('\n');
  let index = 0;
  for (; index < lines.length; index++) {
    const trimmed = lines[index].trim();
    if (trimmed === '' || /^(?:import|export)\b/.test(trimmed)) {
      continue;
    }
    break;
  }
  return {
    body: lines.slice(index).join('\n'),
    imports: lines.slice(0, index).join('\n'),
  };
}

/**
 * Emit a clean Markdown copy of every doc page at build time so the
 * server-rendered CopyPageButton can link to / copy / hand off real Markdown
 * without any client-side DOM scraping.
 *
 * @type {import('@docusaurus/types').PluginModule}
 */
const copyPageButtonPlugin = async function (context) {
  const {siteDir, siteConfig} = context;
  const {baseUrl, url: siteUrl} = siteConfig;
  const outputRoot = path.join(siteDir, 'static', MARKDOWN_NAMESPACE);
  const pages = new Map();
  let latest;

  const resolveSource = source => {
    if (source.startsWith(SITE_ALIAS)) {
      return path.join(siteDir, source.slice(SITE_ALIAS.length));
    }
    return path.isAbsolute(source) ? source : path.join(siteDir, source);
  };

  return {
    // Runs in both dev and production, after every plugin has loaded its
    // content, so we have the authoritative permalink -> source mapping for
    // every doc (including the generated API reference).
    allContentLoaded({allContent}) {
      const docsContent = allContent['docusaurus-plugin-content-docs'];
      if (!docsContent) {
        return;
      }

      // Regenerate from scratch so renamed/removed pages don't leave orphans.
      fs.rmSync(outputRoot, {force: true, recursive: true});

      const normalizedSiteUrl = String(siteUrl || '').replace(/\/$/, '');

      pages.clear();
      latest =
        docsContent.default &&
        docsContent.default.loadedVersions.find(version => version.isLast);
      for (const instance of Object.values(docsContent)) {
        const loadedVersions = (instance && instance.loadedVersions) || [];
        for (const version of loadedVersions) {
          for (const doc of version.docs || []) {
            const sourcePath = resolveSource(doc.source);
            let raw;
            try {
              raw = fs.readFileSync(sourcePath, 'utf-8');
            } catch {
              continue;
            }

            let body = stripFrontMatter(raw);
            let imports = '';
            if (sourcePath.endsWith('.mdx')) {
              ({body, imports} = stripLeadingMdxStatements(body));
            }
            body = body.trim();

            const pageUrl = `${normalizedSiteUrl}${doc.permalink}`;
            const header = /^#\s/.test(body)
              ? `URL: ${pageUrl}\n\n`
              : `# ${doc.title}\n\nURL: ${pageUrl}\n\n`;

            const outputPath = path.join(
              outputRoot,
              `${relativeMarkdownPath(doc.permalink, baseUrl)}.md`,
            );
            fs.mkdirSync(path.dirname(outputPath), {recursive: true});
            fs.writeFileSync(outputPath, `${header}${body}\n`);

            // The error decoder is interactive only, with no article to copy.
            if (
              version === latest &&
              !doc.draft &&
              !doc.unlisted &&
              doc.id !== 'error'
            ) {
              pages.set(doc.id, {
                body,
                imports,
                sourcePath,
                title: doc.title,
                url: pageUrl,
              });
            }
          }
        }
      }
    },

    name: 'copy-page-button',

    postBuild({outDir}) {
      if (latest) {
        writeLlmsFiles({
          outDir,
          pages,
          resolveSource,
          siteConfig,
          version: latest,
        });
      }
    },
  };
};

export default copyPageButtonPlugin;
