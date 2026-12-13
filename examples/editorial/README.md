# 八章研究报告 · Editorial example

这里是可修改的源文件。报告中的地点、读数和图形全部为虚构示例。用本版命令在新目录准备材料，生成详情页并渲染；无需为示例维护 HTML 或另装画图程序。已有目录不会被覆盖。

```sh
report-render new --example editorial --outdir riverside
report-render lint --spec riverside/report.toml --root riverside --strict --fail-on-warn
report-render render --spec riverside/report.toml --root riverside --outdir delivery --validate
```

打开 `delivery/main/report.html`，从研究路线进入第 4 章。点“此处”开始放映，或点“从头”查看封面。第 2 页是分组目录，第 3 页为不编号的背景。第 8 页图表并列，第 15 页是数字条带，第 21 页并排比较两幅图，第 24 页放大原图局部并可跳到对应案例。用“返回”回到原位。“查看正文依据”临时回到正文；“返回放映”恢复原页。完整版第 5 章可另开原生记录页。

“从头”“此处”“返回放映”请求全屏；未获许可时窗口放映。普通放映按一次 Esc 回正文；输入或面板优先取消。要留在窗口放映，用放大镜菜单的全屏按钮。进度条只占一站 Tab，方向键预选，回车或空格确认。

按 W 再按 Shift+Tab 可从初始自由画切到箭头。拖出尖尾渐宽的橙红箭头，按住 Shift 可按 45° 吸附；Z 撤销，X 清除。单击矩形内部选中，再拖动可整体移动，拖动圆点可调整大小；Esc 取消调整。按 Q 拖动画圈，停住不松手，看起笔处先淡出。每段余辉约持续 1.8 秒，松手也按同样速度消散。输入 137% 后回车放大，按 0 复位。翻过封面、目录到正文，注意缩放栏不移动：没有对应依据的页面保留灰色按钮。

- [配置](report.toml) 的 `project.research_map`、`sections`、`presentation.slides` 共用稳定 ID。目录短名、图上标题和口头汇报标题可各自编写。
- [正午数据](observations.tsv) 驱动正文表、放映取行和[详情](detail.toml)。静态图和叙述由作者提供；改数据也须同步更新图和解读。重新生成详情时请从源目录运行 `report-render render --spec detail.toml --root . --out details/records.html --force --validate`，先备份该目录的旧输出。
- 案例展示版式与交互，并不表示任何真实环境的测量值。不要将整个 `_audit` 或未核验的原始资料包交付给读者。

默认配色为官网的暖白和深夜蓝。可以在 `[theme]` 中改 `mode = "dark"` 预览黑夜开场，或保留浅色并加 `palette = "teal"` 对照原青绿。也可用[自定义紫铜色示例](../../docs/presentation.zh.md#配色和切换)替换该块。每次生成到新目录，在新标签页比较，避免同一标签的读者偏好覆盖初始值。

## English

Keep the default TAFFISH palette or set `palette = "teal"` inside `[theme]`. For custom colors replace that block with the [violet and copper example](../../docs/presentation.en.md#color-and-motion). Render to a new directory and compare initial modes in fresh tabs.

Use the three commands above in a fresh workspace. The editable TOML, SVGs and TSV describe fictional routes. The generated main and full reports are independent offline files. The latter adds a native detail in Chapter 5. Switch to English in the sidebar. Choose Start, then use the grouped contents or press G for thumbnails. Inspect evidence and resume on the same page. Back follows actual visits, not slide order.

Start, Current and Resume request fullscreen, falling back to the window if denied. Esc returns to the reader unless an editor or panel takes precedence. Use the fullscreen button to continue windowed. Tab visits the progress rail once; arrows preview and Enter or Space confirms.

Press W then Shift+Tab from freehand to draw a solid arrow that widens from a point. Hold Shift to snap to 45°; Z undoes and X clears. Click inside a rectangle, then drag to move it or drag a handle to resize it. Esc cancels an adjustment. Press Q and trace a circle. Pause with the button down to see the start fade first. Each segment lasts about 1.8 seconds whether or not you release. Enter 137% and press Enter to zoom; 0 resets. The disabled evidence button on the cover keeps zoom controls in place.

The table, selected slide rows and detail use the same TSV. Illustrations and commentary remain authored assets: update both if you change any values. See the [author guide](../../docs/presentation.en.md) for options and distribution boundaries.
