# ListenerGao's Blog

个人博客源码仓库。**源码即仓库**——文章、配置、部署流水线全部在 main 分支，push 即发布。

- **主站**：https://www.listenergao.com （Cloudflare Pages 构建与托管，DNS 托管在 Cloudflare）
- **备份部署**：https://listenergao.github.io （GitHub Actions 构建，部署到 GitHub Pages；对外全站 301 跳转到主站，避免双域名重复内容影响 SEO）

## 技术栈

- [Hexo 8](https://hexo.io/) 静态站点生成器
- [Fluid](https://github.com/fluid-dev/hexo-theme-fluid) 主题（npm 方式安装）
- 评论：[Utterances](https://utteranc.es/)（基于 GitHub Issues）
- 统计：Cloudflare Pages Functions + D1（前台同源 `/count` 显示全站 PV / UV 与文章阅读数）+ Cloudflare Web Analytics（后台访问与性能分析）
- 静态加速：Fluid 第三方 CSS / JS 全部本地化到 `source/vendor/`，通过 `source/_headers` 配置 Cloudflare Pages 长期缓存头
- 图床上传页：Cloudflare Pages Functions + R2，鉴权走 Cloudflare Access（见「图床上传页」一节）

## 视觉定制

深空星空暗色主题：极夜底色 `#050510` + 6 层全屏动态深空背景（60 秒漂移星云、Canvas 2D 程序化银河 / 三色闪烁星芒 / 流星雨、SVG 胶片噪点、四角暗角晕影与右侧半透明青绿 3D 旋转地球）+ 霓虹青绿强调色（`#38f9d7`）+ 深空半透明磨砂玻璃面板。改动集中在以下文件，不改 `node_modules` 里的主题源码：

- `_config.fluid.yml`：锁定全站深空暗色（关闭顶栏浅色切换）、深空色板、系统无衬线字体栈（不引入 webfont）、代码高亮与 Utterances 评论统一 `github-dark`，通过 `custom_js` 挂载 `cobe.min.js` 与 `cosmic-bg.js`
- `source/js/cosmic-bg.js`：全屏 6 层深空动态背景引擎（依赖本地化 `source/vendor/cobe/cobe.min.js`，支持 `prefers-reduced-motion` 静态降级与切后台暂停 rAF）
- `source/css/custom.css`：6 层背景样式、透明全景头图与流光标语、滚动态毛玻璃吸顶导航栏、深空玻璃主面板、17px / 1.85 行距正文排版、代码块 / 表格 / 弹窗深空适配
- `source/js/local-search.js`：覆盖主题默认本地搜索脚本，补充全局 `Esc` 快捷键关闭与关闭后清除搜索按钮聚焦框

## 部署架构

```
push 到 main ─┬─→ Cloudflare Pages 自动构建 ──→ www.listenergao.com（主站）
              │   ├─ public/        ← hexo generate 的静态产物
              │   └─ functions/     ← Pages Functions，提供 /api/upload 与 /count
              └─→ GitHub Actions（.github/workflows/pages.yml）──→ listenergao.github.io
                  （备份部署；Pages 设置绑定了自定义域名，使 github.io 301 跳转到主站。
                   DNS 未指向 GitHub，设置页的 DNS check 警告属预期，勿动。
                   此路径不含 Functions，故备份站没有上传接口）
```

域名 listenergao.com 注册在 Spaceship，NS 记录指向 Cloudflare（即 DNS 托管在 Cloudflare，2026-07-16 迁移，此前为 Vercel 构建托管）。当前 NS 为 `maxine.ns.cloudflare.com` / `peyton.ns.cloudflare.com`，可用 `dig +short NS listenergao.com` 复核：

- DNS、CDN、裸域 301 跳 www（重定向规则）均由 Cloudflare 承担
- Cloudflare Pages 构建参数：构建命令 `npx hexo generate`，输出目录 `public`，环境变量 `NODE_VERSION=22`
- `@listenergao.com` 收件转发用 Cloudflare Email Routing；Resend 发信记录（`send` 子域 MX/SPF、`resend._domainkey` DKIM）在 Cloudflare DNS 中维持原值

## 本地开发

```bash
npm install              # 安装依赖（更新依赖请用官方源，见 CLAUDE.md）
npx hexo new "文章标题"   # 新建文章，生成到 source/_posts/
npx hexo server          # 本地预览 http://localhost:4000
npx hexo generate        # 构建，验证无报错
npx hexo clean           # 构建异常时清缓存
```

## 图床上传页

https://www.listenergao.com/upload-img/ ——拖拽、Cmd+V 粘贴或选文件上传图片，返回公开链接与 Markdown 引用。图片存在 Cloudflare R2（桶 `img`），通过 `img.listenergao.com` 对外提供，出口流量免费。

```
浏览器 /upload-img/ ──POST /api/upload──→ functions/api/upload.js ──R2 binding──→ 桶 img
                                                                                    ↓
                                                    https://img.listenergao.com/年/月/日/[目录/]时间戳.png
```

- **鉴权走 Cloudflare Access**，在边缘拦截，代码里不存在任何凭证。⚠️ Access 应用的目标必须**同时**覆盖 `www.listenergao.com/upload-img*` 和 `www.listenergao.com/api/*`；漏掉后者，上传接口就是公开可写的。改完 Access 配置务必复验，未登录下应为 302：

  ```bash
  curl -o /dev/null -w '%{http_code}\n' -X POST https://www.listenergao.com/api/upload
  ```

- **Pages 项目需要两个绑定**：R2 绑定 `IMG_BUCKET` → 桶 `img`（供 `/api/upload` 使用）；D1 绑定 `STATS_DB` → 数据库 `blog-stats`（供公开计数接口 `POST /count` 使用，刻意避开受 Access 拦截的 `/api/*`）
- 文件名用毫秒时间戳，后缀由 MIME 决定；路径日期固定按 `Asia/Shanghai` 计算（Workers 跑在 UTC，不固定会串天）
- **本地调试 Functions**：`npx wrangler pages dev public --r2 IMG_BUCKET --compatibility-date=2026-08-11`，需 node 22
- **命令行入口**：`node ~/.config/r2/r2img.mjs put <图片> [目录]`（全局工具，不在本仓库，凭证在 `~/.config/r2/img.env`）。两个入口的路径与命名规则一致，改一侧要同步另一侧

## 目录说明

| 路径 | 说明 |
|------|------|
| `source/_posts/` | 文章（Markdown） |
| `source/about/` | 关于页 |
| `source/img/` | 站点图片（头像、favicon、微信二维码、头图 banner.svg） |
| `source/css/custom.css` | 自定义样式（6 层深空背景、深空玻璃面板、滚动态毛玻璃导航栏与排版细节） |
| `source/js/cosmic-bg.js` | 全屏 6 层深空动态背景引擎（银河、闪烁星芒、流星雨与 3D 旋转地球） |
| `source/js/local-search.js` | 本地搜索脚本（覆盖主题默认实现，补充全局 `Esc` 关闭与失焦复位） |
| `source/js/openkounter.js` | 同源访问计数脚本（覆盖主题默认实现，单次 `POST /count` 填充 PV / UV 与文章阅读数） |
| `source/vendor/` | 本地化的第三方 CSS / JS 依赖库（Fluid 依赖 + `cobe` 3D 地球库） |
| `source/_headers` | Cloudflare Pages 响应头与静态资源长期缓存策略（经 `_config.yml` 的 `include` 拷贝到产物） |
| `source/upload-img/index.html` | 图床上传页（纯静态，原样输出） |
| `functions/api/upload.js` | Pages Functions 上传接口，写入 R2（受 Cloudflare Access 保护） |
| `functions/count.js` | Pages Functions 访问计数接口，读写 D1 数据库 `STATS_DB` |
| `_config.yml` | Hexo 站点配置 |
| `_config.fluid.yml` | Fluid 主题覆盖配置（配色、字体、头图） |
| `.github/workflows/pages.yml` | GitHub Pages 部署流水线 |
| `ROADMAP.md` | 项目进度与踩坑记录 |
| `source/google*.html` | Search Console 所有权验证文件，**不可删除** |
