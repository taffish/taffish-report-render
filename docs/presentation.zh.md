# 0.5.0-r1 · 阅读、放映与分版交付

[English](presentation.en.md) · [旧版正文规范](report-spec.zh.md) · [目录](toc.zh.md)

**最短路径**：在一个新工作目录中使用已验证的固定版本 launcher。以下 rr 是 shell 变量；镜像内命令为 report-render。完整版不等于原始资料包。

```sh
rr=taf-taffish-report-render-v0.5.0-r1
"$rr" -- --version
"$rr" capabilities --json
"$rr" new --example presentation --outdir demo
"$rr" validate-spec --spec demo/report.toml --root demo
"$rr" lint --strict --fail-on-warn --json --spec demo/report.toml --root demo
"$rr" explain --spec demo/report.toml --root demo --json
"$rr" render --spec demo/report.toml --root demo --outdir delivery --validate
"$rr" inspect-html delivery/main/report.html --validate --json
"$rr" list-assets delivery/full/report.html --json
```

打开 `delivery/main/report.html`，选择“讨论”，滚到第二张图“1.2 组内分布”再点“从此处放映”，应从 compare 开始。第一张图因显式入口会打开 means。点“依据”看正文或点编号查题录，再点“继续放映”回到原方案和原页。“上一页”按方案顺序，“返回”按实际访问历史。

按 W 或 P 开关画笔。editorial 工具条在右上角画笔旁展开，窄屏收为图标。开笔时 Tab 依次切换自由画、矩形、直线、箭头，Shift+Tab 反向；落笔中、重复按键、选页、设置或输入时不切笔。绘制过程中保持十字光标，四种笔形共用橙红色。箭头从尖尾逐渐加宽，实心箭尖指向松手处。按住 Shift 可画正方形或按 45° 吸附。

开笔后，单击矩形内部或边缘、直线或箭头即可选中。靠近时有悬停提示。拖动选中图形（包括框内）整体移动，拖动圆点调整角或端点。重叠时优先选中控制点，其次是最近的线条，再其次是矩形内部。未选中时直接拖动仍可从同一点起笔，矩形内部也可作画。松手或意外中断会保留最后一个有效位置，按一次 Z 撤销整次调整。单击空白或按 Esc 取消选择；拖动编辑中按 Esc 放弃本次调整。Delete 或 Backspace 删除所选图形。Z 或 Ctrl/⌘+Z 逐步撤销绘制、移动、调整、删除和清空；X 清空。自由画不单独编辑。收笔保留笔迹，笔迹仅存于当前会话的同一方案、页面和布局，不改源图。

阅读和放映按 `languages` 的顺序显示语言。双语并列显示并高亮当前项（例如“中文｜English”，窄屏“中｜EN”），单语不显示切换器，三种及以上用下拉菜单。经典版式窄屏放映时先打开“工具”。键盘可用 Tab 定位，按 Enter 或空格选择按钮。点击当前语言不会刷新。

切换语言时，正文局部或当前放映页约 160 毫秒淡入；开启减少动态时直接切换。切换不新增历史记录，保留页码、缩放、可用范围内的平移和同页笔迹，撤销跨语言生效。若翻译改变页面高度，标注按画布比例映射，不自动识别图中对象。请让各语言图片的构图和位置一致，尤其是在放大标注前。

Q 或 L 切换激光笔。按住拖动，光点后方留下带亮芯和红色柔光的曲线，两端圆润收尾。每段从画下时起独立计时，前 0.3 秒保持高亮，随后逐渐变淡变细，约 1.8 秒后消失。停住时仍能指向目标，余辉继续变细、变淡。松手只停止绘制，不会加快或重启淡出。再次划动不会连接前一笔。切页、切工具或失焦会清除余辉。轨迹不计入笔迹；开启减少动态效果时只显示光点。

同一屏宽、语言和操作模式下，editorial 的页眉、背景、缩放与翻页控件不随页面类型跳动。没有正文依据的页面保留禁用按钮；末页的“结束”在“下一页”原位。章节进度只在适用页面显示，封面、目录和图表仍有各自的内容排版。

editorial 的“从头”“此处”“返回放映”请求全屏，拒绝或不支持时退回窗口。其他样式从窗口开始。普通放映按一次 Esc 即回正文，包括浏览器先退出本报告全屏的情况。输入、选页（G）、设置或窄屏工具展开时，Esc 先取消当前操作；浏览器也可能同时退出全屏。只想回到窗口继续放映，请使用全屏按钮（editorial 在放大镜设置中）。“查看正文依据”可暂离后继续。

方向键、空格、Home/End 翻页。鼠标或触摸跳页不留下选中框。收笔后 Tab 导航，整条进度只占一站；聚焦进度时用方向键或 Home/End 预选，Enter 或空格确认，Tab 离开不跳页。焦点与当前页分别标记。输入框、模型及局部控件优先使用自己的按键。

用滑轨或在百分比框输入 100–500 的整数（如 137 或 137%），回车确认；Esc 或失焦取消。滑轨左右键每次 1%，也可用 +/−、Alt/Option+滚轮缩放，拖动平移，按 0 或复位按钮恢复 100%。打印仍以正文为准。

放大后右下角显示当前页面的缩略导航。单击任意位置定位；抓住视口框拖动时，主画面实时跟随。收笔后可用 Tab 聚焦缩略导航，方向键每次平移四分之一屏，Enter 或空格回到中央。预览按页面布局绘制，含文字、图表和已完成的标注；模型显示静态示意，不同步三维旋转。恢复 100% 或翻页时收起。

打印时会展示表格中已嵌入的全部行，不受屏幕折叠或筛选影响。仅嵌入预览的表仍是节选；完整数据请查源文件。交付前请用实际纸张尺寸核对宽表和续页表头。

## 八章成品版式

要检查完整外观，在新目录中把上面的 `new --example presentation` 换成 `new --example editorial`，其余命令不变。[源配置](../examples/editorial/report.toml)和[使用说明](../examples/editorial/README.md)包含 8 章、29 页、双语和全版独有的明细表。不是把最小例重新配色：正文和放映分别组织同一批图与表。

```toml
[theme]
preset = "editorial"
mode = "light"

[body]
section_style = "hierarchical"
reading_mode = "normal"

[project.research_map]
title = {zh = "研究路线", en = "Research roadmap"}

[[project.research_map.groups]]
id = "walks"
title = {zh = "沿河步道的遮阴分布", en = "Shade along the river"}
question = {zh = "哪里可以走在树荫下？", en = "Where is there shade?"}
agenda_label = {zh = "比较步道", en = "Compare routes"}
sections = ["routes"]
chapters.routes = {number = "1", label = {zh = "路线分区", en = "Routes"}}
```

这是配置片段，需有同名顶层章 `routes`。章号和短名只负责显示，不改正文编号、ID 或顺序。组内 chapters 必须引用本组 sections；未设短名时研究路线用目录名或章标题。放映分组用 agenda_label 或组名，组内用首张的 agenda_title、路线短名或章标题；chapter_label 是进度栏短名。不需要在封面或正文重写路线。

放映先给 cover 的标题、副题和本地 artwork / artwork_alt，接 agenda。背景图页可给 `front_matter = true`：保留正文依据，在 editorial 下不占章节进度。不与 `chapter_intro = true` 同用，后者是章内首页。图例用 figure_legend；缩略图栏 G、查看正文和返回放映可配合使用。单击放大镜还可选择全屏与跟随系统。主色、排版和交互由工具提供，插图、图中标注、翻译和每页解读须由作者准备。正文维持 normal 可保留说明卡字号与留白；compact 会压紧排版。旧模板不自动启用。

## 配色和切换

schema 0.2 的 `preset` 只选版式。省略 `palette` 时使用 `taffish`，取自品牌官网首页的暖白与深夜蓝，颜色随版本内置，不联网。要沿用原青绿色，设 `palette = "teal"`。旧 schema 0.1 不变。

`mode` 设定首次打开的模式：`light`（默认）、`dark` 或 `system`。同一标签页内的选择优先于初始值；从父报告打开的原生详情优先沿用传入的模式。系统模式会响应设备外观变化。阅读和放映共用选择，打印保留白底。换色约 200 毫秒，翻页约 160 毫秒，图片或模型就绪后再换页。系统开启减少动态效果时直接切换。

自定义示例：替换原有的 `[theme]`，不要重复声明。两种模式都未写 `surface`，卡片因此保留默认颜色。

```toml
[theme]
preset = "editorial"
mode = "light"
palette = "custom"

[theme.light]
primary = "#70429b"
accent = "#976332"
background = "#f7f3fb"

[theme.dark]
primary = "#d5afff"
accent = "#f3c28f"
background = "#181320"
```

只有 `custom` 可以填写 `[theme.light]` 或 `[theme.dark]`，至少一项；未填的颜色继承同模式官网色。支持 `primary`（主操作）、`accent`（装饰线）、`background`（页面底色）、`surface`（卡片），只接受带 # 的六位十六进制值。`lint --strict --fail-on-warn` 会拦截主色与正文等常用配对对比度不足的配置；不代替投影和原图检查。不要用主题表达科研分组，原图、数据图例和画笔配色独立。

## 作者接口

- 旧输入不改，默认 schema 0.1，单版仍用 `--out FILE`。新版显式 `schema_version = "0.2"`，用 `schema --schema-version 0.2` 导出。章、普通组件、页、方案都给稳定 ID；标题编号自己写。集合被引用时给 id_prefix 与行 component_id/id。0.2 标题按 languages 提供，language_default 在其内；多语图片用 image_by_language 和 alt，不能再给 image。
- `body.section_style` 默认 cards，hierarchical 要求父先子后、分支连续、最多五层；`body.reading_mode` normal/compact。`toc.interaction` 默认 follow，manual 显式独立收起。组件 toc.visible=false 不删除正文。project.research_map.groups 引用顶层章；links 给 label 和 section 或 component。table_preview.columns 用 key、label 及可选 unit、description、baseline。legends 的 key 可经 legend 数组复用。citations 只引用 references 的 id；显式 number 优先，共同正文先编号。
- `theme.preset` 为 classic、academic、delivery、minimal、editorial；mode 为 light、dark、system。brand 可选 short_name、logo_light、logo_dark、footer。主题不更改科学图的颜色。无自定义 HTML、脚本、样式或 CDN。
- `presentation.slides` 定义一次，`presentation.decks` 的 slides 按 ID 组合；缺省按声明顺序，default_deck 缺省第一套。entries 显式将正文组件映射到方案内对应页；否则用本方案首个匹配，再找所属章或祖先。target_slide 必须在所有引用本页的方案中可达。
- 在页上用 `citations = ["guide"]` 引用文献；放映按本页、图表组件的次序合并去重，编号来自当前版本的书目。封面、目录、章节、概览和结束页可成对设置本地 artwork 和本地化 artwork_alt；目录插图与章按钮同时显示。切语言或跨窄屏断点不会另算一次访问。
- 引用源表时，放映表格和 `rows_layout = "strip"` 条带都会继承 table_preview.columns 中对应列的 label、unit。table_note 用于额外说明。内联 rows 没有源表，单位需写在 columns 中。
- 内容页写 title、summary、reader_section、components。single 一张图；pair 两张不同图；reader_component 可显式指定返回点。figures 与图同序，viewbox=[x,y,w,h] 仅裁带有效 viewBox 的本地 SVG 的展示副本。figure_table 使用图和表的 row_key、row_ids、columns，保留源顺序；或仅图加 columns 与矩形 rows。models 允许 1–4 个 structure_viewer，展示专用的放入 presentation.resources，并指定实际正文 reader_component。metrics 显式声明 label、unit、direction、range、denominator、source、value 或 missing=true。无 WebGL 时标注降级。cover、agenda、end 不需占位图；chapter、overview 给 reader_section。
- 无 editions 时只生成一份。声明 `editions.build = ["main", "full"]` 后用全新 --outdir，或 `--edition full --out NEW/report.html`，均拒绝 --force。仅详情入口、关联资料、标题后缀和 notices 导读可限版；完整输入在 _audit，绝不整目录交付。每版 report.effective.json 可重放内容，但不保留版别身份。两版共用主图和数值，详情同 detail_id 要求同内容和语言。详情统计分直达、仅嵌套、并集；第三方无索引不能断言完整。只嵌入受信 HTML，独立文档不是安全沙箱。
- `assets.sharing` 为 off、document（默认，正文和放映复用图）、native（另对参与同协议的详情分块复用）。delivery.mode=package_paths；sources 中 path 相对 package_id 指定的交付包，不是 --root。exact 给 asset 和可比摘要，data 指向原数据，prior 给 prior_package_id；都需外部清单复验。只有明确 embed_download=true 和根内 source 才会内嵌下载，限 20 MB 和允许类型。未核包不能当作已交付。
- report_views.json 记录页序和返回点，report_relations.json 区分运行输入与资料，report_build.json 绑定本版文件。校验和查错不等于数字签名。单文件 inspect-html 不依赖 sidecar，目录 list-assets 会核对缺失或串版。50,000,000 字节提示，100,000,000 起 inspect 退出非零。

原始多版配置即使只用 `--edition main` 仍会预检全部声明版的资源。保留版别身份请使用原 TOML 和完整资源根。只复现单版内容可将 `report.effective.json` 作为 `--spec`，使用该版所需资源和新的 `--out`，不加 `--edition`；版别为 null，HTML 摘要可能改变。

## 迁移与复现

普通 migrate 保留版别和页面，带 --root 才展开集合；无根预检不能替代有根检测。原型用 `migrate --from presentation-prototype --spec old.toml --format toml --out converted.toml`，主全分别迁移后人工合并，冲突不猜。先比较往返解析树，再比较页面、语言、图像摘要和资料。不要让 Flow 修改生成的 HTML。长样例见 README。
