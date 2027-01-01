// The DSH client owns keyboard navigation, theming and popup dismissal.
export const inject = ['commandUi', 'sessions', 'slots', 'remote', 'remote.commands']
export const choices = [
  { id: 'panel', label: '个人能力档案', badge: '评测', detail: '真实诊断、历史趋势与一键复测' },
  { id: 'demo', label: '查看示例对比', badge: '离线', detail: '用样例查看改善、退化和执行错误' },
  { id: 'scan', label: '提取本次会话的纠正记录', detail: '在当前会话中找到可复测的要求' },
  { id: 'list', label: '打开评测目录', detail: '查看测试集、历史报告和已保存的看板' },
  { id: 'preview', label: '生成示例看板', badge: 'HTML', detail: '在本地保存完整的对照报告' },
  { id: 'help', label: '查看操作指南', detail: '审核、导出、复测与对照命令' },
]
const css = `
dialog.evalview{color-scheme:light dark;--ink:#172943;--paper:white;--muted:#576984;--line:#dfe6ef;--bad:#ae3247;--good:#087764;background:var(--paper);color:var(--ink);width:min(650px,92vw);max-height:85vh;padding:0;border:0;border-radius:19px;margin:auto;box-shadow:0 20px 75px #10274935;font:14px/1.6 "Segoe UI","Microsoft YaHei UI",sans-serif}
dialog.evalview::backdrop{background:#0e203657;backdrop-filter:blur(3px)}
.evalview header{display:flex;align-items:center;gap:10px;margin:0;padding:16px 23px;font-size:16px;font-weight:650;border-bottom:1px solid var(--line)}
.evalview button{margin-left:auto;border:0;cursor:pointer;background:transparent;color:inherit;font-size:24px;padding:0 5px;border-radius:6px;line-height:28px}
.evalview button:hover{background:#7d91bb22}
.evalview article{padding:20px 24px 24px}
.evalview h2{font-size:21px;font-weight:650;margin:0 0 12px}
.evalview pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;color:var(--muted);margin:10px 0}
.evalview .ev-score{background:#162f55;border-radius:12px;color:white;padding:17px 22px;display:flex;align-items:center;justify-content:space-between;margin:15px 0 6px}
.ev-score span{font-size:12px;color:#bed4f7}
.ev-score b{font-size:23px;display:block;line-height:1.3}
.ev-score b:last-child{color:#71e3cc}
.evalview section{display:grid;grid-template-columns:76px 1fr auto;padding:16px 0;gap:10px;align-items:baseline;border-bottom:1px solid var(--line)}
.evalview section b{color:var(--muted);font-size:13px}
.evalview .gain b{color:var(--good)}.evalview .loss b{color:var(--bad)}
.evalview small{display:block;font-size:12px;margin-top:6px;color:var(--muted)}
.evalview details{margin-top:16px;font-size:13px}.evalview summary{cursor:pointer}
@media(prefers-color-scheme:dark){dialog.evalview{--ink:#edf3ff;--paper:#1a2538;--muted:#bbc9dd;--line:#344662;--bad:#ff91a6;--good:#66d9bb}}
@media(max-width:530px){.evalview section{grid-template-columns:1fr auto}.evalview section div{grid-row:2;grid-column:1/-1}.evalview .ev-score{padding:12px}.ev-score b{font-size:18px}}
`
function show(title, text, request, execute) {
  const dialog = document.createElement('dialog')
  dialog.className = 'evalview'
  dialog.innerHTML =
    '<style>' +
    css +
    '</style><header><svg width="26" height="26" viewBox="0 0 32 32"><path fill="#5276ec" d="M1 4h12l8 12-8 12H1l8-12z"/><path fill="#18ae99" d="M16 4h8l8 12-8 12h-8l8-12z"/></svg>DSH Eval<button aria-label="关闭">×</button></header><article></article>'
  const add = (root, tag, value) => {
    const el = document.createElement(tag)
    el.textContent = value
    root.append(el)
    return el
  }
  const body = dialog.querySelector('article')
  const rows = [
    ...text.matchAll(
      /^(疑似退化|表现改善|稳定通过|表现波动|无法判断|持续失败) +([\w-]+) +(\d+\/\d+ → \d+\/\d+)\r?\n +(.+)$/gm,
    ),
  ]
  const rates = text.match(/有效试验通过率 (\d+\.\d+%)[^\n]*?→ (\d+\.\d+%)/)
  if (request) {
    profilePanel(body, add, JSON.parse(text), request, execute)
  } else if (rows.length && rates) {
    add(body, 'h2', '行为回归对照')
    const score = add(body, 'div', '')
    score.className = 'ev-score'
    add(add(score, 'span', '基线通过率'), 'b', rates[1])
    add(score, 'span', '→')
    add(add(score, 'span', '候选通过率'), 'b', rates[2])
    add(score, 'span', '离线示例')
    for (const [, status, id, ratio, description] of rows) {
      const row = add(body, 'section', '')
      row.className = status === '疑似退化' ? 'loss' : status === '表现改善' ? 'gain' : 'same'
      add(row, 'b', status)
      add(add(row, 'div', description), 'small', id)
      add(row, 'strong', ratio)
    }
    add(body, 'small', '示例只演示评分逻辑，不代表线上模型表现。')
    const details = add(body, 'details', '')
    add(details, 'summary', '查看提取记录和完整结果')
    add(details, 'pre', text)
  } else {
    add(body, 'h2', title)
    add(body, 'pre', text)
  }
  dialog.querySelector('button').onclick = () => dialog.close()
  dialog.onclose = () => dialog.remove()
  document.body.append(dialog)
  dialog.showModal()
}
async function openProfile(ctx, sessionId, display) {
  const execute = async (action) => {
    const result = await ctx.remote.commands.execute(sessionId, '/regression ' + action, [])
    const value = result.value?.result
    if (!result.ok || !value || value.kind === 'error') throw Error(value?.text || '未能读取个人档案')
    return value.text
  }
  const request = (action = 'show') => execute('panel ' + action)
  return display('个人能力档案', await request(), request, execute)
}

const entryCss = `
button.dsh-eval-entry{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:none;padding:0 11px;height:38px;cursor:pointer;font:inherit;font-size:13px;font-weight:550;white-space:nowrap;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-button-elevated-fill);border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md,10px)}
button.dsh-eval-entry.compact{height:36px;width:36px;padding:0;background:transparent;border:0}
button.dsh-eval-entry:hover{background:var(--dsw-alias-button-floating-hover)}
button.dsh-eval-entry:focus-visible{outline:2px solid #5685f5;outline-offset:2px}
`

function mountSidebar(ctx, React) {
  const h = React.createElement
  const name = 'sidebar.session.action'
  let opening = false
  async function onClick() {
    if (opening) return
    opening = true
    try {
      const sessions = Object.values(ctx.sessions.list.getSnapshot().byId)
      const current = sessions.find((row) => row.retainedBy.mainView > 0)
      if (!current) return show('个人能力档案', '请先打开一个会话，再点击侧栏「评测」。')
      await openProfile(ctx, current.id, show)
    } catch (error) {
      show('个人能力档案', error.message || '未能读取个人档案')
    } finally {
      opening = false
    }
  }
  ctx.slots.inject(name, () =>
    ctx.slots.register({ name, id: 'dsh-eval', order: 100 }, ({ children, wide }) =>
      h(
        React.Fragment,
        null,
        children,
        h('style', null, entryCss),
        h(
          'button',
          {
            type: 'button',
            className: wide ? 'dsh-eval-entry' : 'dsh-eval-entry compact',
            title: '打开 DSH Eval 个人能力档案',
            'aria-label': '评测',
            'aria-haspopup': 'dialog',
            onClick,
          },
          h(
            'svg',
            { width: 18, height: 18, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true },
            h('path', {
              d: 'M2 11h3.5L8 4l4 12 2.5-7H18',
              stroke: '#5481ee',
              strokeWidth: 2,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            }),
          ),
          wide && '评测',
        ),
      ),
    ),
  )
}

export function apply(ctx, React) {
  mount(ctx, show)
  if (React) mountSidebar(ctx, React)
}
export function mount(ctx, display) {
  ctx.effect(
    () =>
      ctx.commandUi.decorate({
        name: 'regression',
        available: (session) => Boolean(ctx.sessions.binding(session.sessionId)?.session),
        ui: {
          kind: 'popupSelect',
          options: async () => choices,
          async onSelect({ id }, { sessionId }) {
            const session = ctx.sessions.binding(sessionId)?.session
            if (!session || !choices.some((c) => c.id === id)) throw Error('请重新打开评测菜单')
            if (id === 'panel') return openProfile(ctx, sessionId, display)
            const action = id === 'preview' ? 'demo preview-' + Date.now() : id
            const result = await ctx.remote.commands.execute(sessionId, '/regression ' + action, [])
            if (!result.ok || !result.value) throw Error('当前会话未加载 DSH Eval')
            display(choices.find((c) => c.id === id).label, result.value.result.text)
          },
        },
      }),
    'DSH Eval menu',
  )
}

const profileCss = `
dialog.evalview:has(.ev-profile){
  --ink:#18243a;--muted:#5c6b81;--sub:#647289;--line:#e3e8f0;--bg:#f5f7fb;--tint:#ebf1ff;
  --blue:#275ae0;--bad:#bd364e;--rose:#fff0f2;--good:#027866;--mint:#ddf7ef;
  --splash:#f5f8ff;--rail:#f6f8fc;--track:#dce5f7;--stroke:#abb9d1;
  width:min(1040px,95vw);height:min(858px,94dvh);max-height:none;max-width:none;
  background:var(--paper);overflow:hidden;border-radius:20px;box-shadow:0 24px 100px #12234b38,0 0 0 1px #192f5012
}
.evalview:has(.ev-profile)::backdrop{background:rgb(23 36 61 / 30%);backdrop-filter:blur(5px)}
.evalview:has(.ev-profile)>header{position:absolute;z-index:2;top:22px;right:22px;border:0;padding:0}
.evalview:has(.ev-profile)>header>svg{display:none}
.evalview:has(.ev-profile)>header{font-size:0;gap:0}
.evalview:has(.ev-profile)>header button,.ev-profile .ev-iconbutton{border:none;background:transparent;border-radius:8px;color:var(--muted);width:32px;height:32px;font:22px/1 Arial;padding:0;display:grid;place-items:center}
.evalview:has(.ev-profile)>header button:hover,.ev-profile .ev-iconbutton:hover{background:var(--tint);color:var(--blue)}
.evalview article.ev-profile{height:100%;display:grid;grid-template-columns:190px minmax(0,1fr);padding:0;isolation:isolate;overflow-wrap:anywhere;font:14px/1.5 "Segoe UI Variable","Segoe UI","Microsoft YaHei UI","PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
.ev-profile *{box-sizing:border-box}
.ev-profile :is(h2,h3,p,small,details,pre){margin:0}
.ev-profile h2{font-size:23px;line-height:32px;letter-spacing:-.4px;font-weight:680}
.ev-profile h3{font-size:15px;line-height:24px;font-weight:650}
.ev-profile small{font-size:12px;line-height:1.6;color:var(--sub)}
.ev-profile .ev-flex{display:flex;align-items:center;gap:9px}
.ev-profile .ev-actions{justify-content:space-between}
.ev-profile .ev-icon{display:inline-flex;flex:none;align-items:center;justify-content:center;vertical-align:middle}
.ev-profile :is(button,input,select){font:inherit;font-size:13px;line-height:20px;max-width:100%;min-width:0;margin:0;border:1px solid var(--line);background:var(--paper);color:var(--ink);border-radius:8px;padding:7px 11px}
.ev-profile select{cursor:pointer;text-overflow:ellipsis;max-width:180px}
.ev-profile button:hover{background:var(--bg);border-color:var(--stroke)}
.ev-profile button:disabled{opacity:.55;cursor:default}
.evalview :is(button,summary,input,select):focus-visible{outline:3px solid #6b96ff;outline-offset:1px}
.ev-profile button.primary{background:#275be4;color:white;border-color:#2154da;box-shadow:0 2px 3px #1746c12b;display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:9px 18px;font-weight:600;font-size:14px}
.ev-profile button.primary:hover{background:#184fd6}
.ev-profile :is(nav button,.primary,.ev-opts button) .ev-icon{order:-1}
.ev-profile :is(.ev-bar,.ev-gauge,.ev-gauge strong,.ev-note b:before,.ev-state:before,.ev-opts button:after){corner-shape:round}
.ev-profile .ev-plot>small,.ev-profile .ev-bar span,.ev-profile .ev-setting .ev-flex small{white-space:nowrap}
.ev-profile .ev-setting .ev-flex small{min-width:25px}
.ev-profile .ev-setting .ev-flex{flex:none}
.ev-profile .ev-chart .ev-block-title{margin-bottom:0}
.ev-profile .ev-badge .ev-icon{order:-1}
.ev-profile .ev-summary{max-width:150px}
.ev-profile .ev-setting + .ev-setting{padding-bottom:9px}
.ev-profile .ev-opts button.selected:after{corner-shape:round}
.ev-profile .ev-history .ev-icon{order:1}
.ev-profile aside{display:flex;flex-direction:column;gap:20px;min-width:0;padding:25px 14px 19px;background:var(--rail);border-right:1px solid var(--line)}
.ev-profile .ev-brand{display:flex;align-items:center;gap:9px;padding:0 9px;font:680 19px/26px "Segoe UI",sans-serif;letter-spacing:-.6px}
.ev-profile aside select{width:100%;font-weight:550;height:36px}
.ev-profile aside small{padding:0 10px}
.ev-profile nav{display:grid;gap:5px}
.ev-profile nav button{border:0;background:transparent;color:var(--muted);padding:10px 13px;display:flex;align-items:center;gap:11px;font-weight:550;font-size:14px}
.ev-profile nav button:hover{color:var(--ink);background:var(--tint)}
.ev-profile nav .selected,.ev-profile nav .selected:hover{background:var(--tint);color:var(--blue);font-weight:650}
.ev-profile .ev-quota{margin-top:auto;padding:0 9px}
.ev-profile .ev-quota small{padding:0}
.ev-profile .ev-meter{margin:10px 0 18px;height:6px;border-radius:10px;overflow:hidden;background:var(--track)}
.ev-meter div{height:100%;background:var(--blue);border-radius:inherit}
.ev-profile .ev-state{color:var(--muted);font-size:12px;display:flex;gap:7px;align-items:center}
.ev-profile .ev-state:before{content:"";width:7px;height:7px;border-radius:50%;background:var(--stroke)}
.ev-profile .ev-state.on:before{background:#13ab8d}.ev-profile .ev-state.paused:before{background:#e69b24}
.ev-profile .ev-main{min-width:0;min-height:0;display:flex;flex-direction:column;position:relative}
.ev-profile .ev-head{padding:22px 60px 16px 28px;gap:12px}
.ev-profile .ev-head h2{margin-right:auto}
.ev-profile .ev-head small{white-space:nowrap}
.ev-profile .ev-scroll{padding:0 28px 12px;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;flex:1}
.ev-profile .ev-footer{padding:15px 28px;border-top:1px solid var(--line);gap:16px;flex-wrap:wrap}
.ev-profile .ev-footer small{max-width:65%}
.ev-profile .ev-red{color:var(--bad)}
.ev-profile .ev-green{color:var(--good)}
.ev-profile .ev-faint{color:var(--sub)}
.ev-profile .ev-banner{font-size:13px;line-height:1.6;background:var(--bg);padding:8px 12px;margin:0 0 10px;border-radius:8px}
.ev-profile .ev-overview{display:flex;align-items:center;gap:21px;padding:20px 24px;border-radius:14px;background:linear-gradient(110deg,var(--tint),var(--splash));border:1px solid var(--track)}
.ev-profile .ev-gauge{width:96px;aspect-ratio:1;border-radius:50%;display:grid;place-items:center;flex:none;background:conic-gradient(var(--blue) var(--rate),var(--track) 0)}
.ev-profile .ev-gauge strong{display:grid;place-items:center;width:calc(100% - 16px);aspect-ratio:1;background:var(--paper);border-radius:50%;font-size:23px;letter-spacing:-.8px;font-weight:680}
.ev-profile .ev-overview h3{font-size:20px;line-height:1.4;margin:0 0 6px;letter-spacing:-.3px}
.ev-profile .ev-overview p{font-size:13px;color:var(--muted)}
.ev-profile .ev-summary{padding-left:24px;margin-left:auto;border-left:1px solid var(--track);display:grid;gap:8px;min-width:29%}
.ev-profile .ev-summary .ev-flex{font-size:13px;font-weight:540;gap:8px}
.ev-profile .ev-summary strong{margin-left:auto;font-size:16px;line-height:20px}
.ev-profile .ev-block-title{margin:20px 0 10px}
.ev-profile .ev-case{border-top:1px solid var(--line);font-size:14px}
.ev-profile summary{list-style:none}
.ev-profile summary::-webkit-details-marker{display:none}
.ev-profile .ev-case>summary,.ev-profile .ev-case>div:first-child{display:flex;align-items:center;gap:12px;padding:13px 0}
.ev-profile .ev-case summary:hover strong,.ev-profile .ev-evidence summary:hover{color:var(--blue)}
.ev-profile .ev-case strong{font-size:15px;font-weight:650}
.ev-profile .ev-case-label{min-width:0;display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.ev-profile .ev-case-label small{font:12px/1.5 Consolas,monospace}
.ev-profile .ev-badge{display:inline-flex;align-items:center;gap:4px;background:var(--bg);font-size:12px;line-height:21px;padding:2px 8px;border-radius:6px;white-space:nowrap;font-weight:600;flex:none}
.ev-profile .ev-badge.ev-red{background:var(--rose)}.ev-profile .ev-badge.ev-green{background:var(--mint)}
.ev-profile .ev-pair{margin-left:auto;white-space:nowrap;display:flex;gap:12px;align-items:center;font-size:14px;font-weight:600;flex:none}
.ev-profile .ev-pair>.ev-icon{color:var(--sub)}
.ev-profile .ev-pair span{display:flex;gap:3px;align-items:center}
.ev-profile .ev-pair i{height:14px;width:6px;border-radius:2px;background:var(--track)}
.ev-profile .ev-pair i:first-child{margin-left:5px}
.ev-profile .ev-pair i.pass{background:currentColor}
.ev-profile .ev-case .ev-chevron,.ev-profile .ev-evidence .ev-chevron{color:var(--sub)}
.ev-profile .ev-case>div .ev-chevron{visibility:hidden}
.ev-profile details[open]>summary .ev-chevron{transform:rotate(180deg)}
.ev-profile .ev-notes{background:var(--bg);padding:4px 16px;border-radius:10px;margin:0 0 13px}
.ev-profile .ev-note{display:grid;grid-template-columns:72px minmax(0,1fr) auto;align-items:baseline;gap:2px 9px;padding:10px 0;font-size:13px}
.ev-profile .ev-note+.ev-note{border-top:1px solid var(--line)}
.ev-profile .ev-note b{font-size:12px;display:flex;align-items:center;gap:6px}
.ev-profile .ev-note b:before{content:"";width:6px;height:6px;background:currentColor;border-radius:100%}
.ev-profile .ev-note small{grid-column:2/-1}
.ev-profile .ev-note span{font-size:12px;color:var(--muted)}
.ev-profile .ev-evidence{border-top:1px solid var(--line);padding-top:13px}
.ev-profile .ev-evidence summary{display:flex;gap:6px;align-items:center;color:var(--muted);font-size:13px;margin-bottom:7px}
.ev-profile .ev-evidence small{margin-top:4px}
.ev-profile .ev-path,.ev-profile .ev-code{padding:10px 12px;background:var(--bg);font:12px/1.6 Consolas,monospace;border-radius:7px;user-select:all;cursor:text;margin-top:6px}
.ev-profile .ev-chart{border:1px solid var(--line);border-radius:12px;padding:14px 18px}
.ev-profile .ev-chart .ev-flex{flex-wrap:wrap}
.ev-profile .ev-chart select{padding:5px 10px}
.ev-profile .ev-chart h3{display:flex;align-items:center;gap:8px}
.ev-profile .ev-plot{display:flex;align-items:stretch;position:relative;height:132px;margin:27px 0 7px 40px;background:linear-gradient(0deg,var(--line) 1px,transparent 1px) 0 0/100% 50%;border-top:1px solid var(--line)}
.ev-profile .ev-plot button{position:relative;flex:1;border:none;background:transparent;min-width:0;padding:0;display:block}
.ev-profile .ev-plot button:hover{background:#6389ff0c}
.ev-profile .ev-plot>small{position:absolute;right:calc(100% + 9px);transform:translateY(50%);font-size:11px}
.ev-profile .ev-line{position:absolute;inset:0;pointer-events:none}
.ev-profile .ev-line svg{display:block;height:100%;width:100%;overflow:visible}
.ev-profile .ev-bar{position:absolute;left:50%;transform:translate(-50%,50%);width:10px;height:10px;border-radius:50%;background:var(--paper);border:2px solid var(--blue)}
.ev-profile .ev-focus,.ev-profile button:hover .ev-bar{background:var(--blue);box-shadow:0 0 0 5px #4878ff24}
.ev-profile .ev-bar span{position:absolute;font-weight:650;bottom:7px;left:50%;transform:translateX(-50%);font-size:12px;color:var(--blue)}
.ev-profile .ev-axis{display:flex;padding-left:40px}
.ev-profile .ev-axis small{text-align:center;flex:1;font-size:11px}
.ev-profile .ev-legend{font-size:12px;color:var(--muted)}
.ev-profile .ev-legend:before{content:"";width:17px;border-top:2px solid var(--blue)}
.ev-profile .ev-legend.base:before{border-top:2px dashed var(--stroke)}
.ev-profile .ev-chart>small{margin-top:10px}
.ev-profile .ev-history{display:grid;grid-template-columns:1.6fr 1fr 1fr 1fr 16px;gap:8px;width:100%;padding:11px 7px;text-align:left;align-items:center;border-radius:0;background:none;border:none;border-top:1px solid var(--line)}
.ev-profile .ev-history b{font-weight:600}
.ev-profile .ev-history .ev-icon{color:var(--sub)}
.ev-profile .ev-history.ev-active{background:var(--splash)}
.ev-profile .ev-setting{border-top:1px solid var(--line);padding:18px 0}
.ev-profile .ev-setting:first-child{border-top:none}
.ev-profile .ev-opts{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:12px 0}
.ev-profile .ev-opts button{position:relative;display:grid;gap:7px;justify-items:start;text-align:left;padding:15px;font-weight:600;font-size:14px}
.ev-profile .ev-opts button:after{content:"";position:absolute;right:14px;top:16px;border:1px solid var(--stroke);width:13px;height:13px;border-radius:50%;box-sizing:border-box}
.ev-profile .ev-opts button.selected{background:var(--splash);border-color:var(--blue);color:var(--blue)}
.ev-profile .ev-opts button.selected:after{border:4px solid var(--blue)}
.ev-profile .ev-opts small{font-weight:400}
.ev-profile label{display:block;font-weight:600;font-size:14px}
.ev-profile .ev-setting input{width:112px;font-size:15px;font-weight:600;text-align:right}
.ev-profile .ev-setting small{margin-top:3px}
.ev-profile .ev-callout{padding:12px 15px;border-radius:10px;background:var(--bg);font-size:13px;color:var(--muted)}
.ev-profile .ev-empty{margin:auto;width:min(540px,90%);padding:25px 0}
.ev-profile .ev-empty h3{margin:18px 0 6px}
.ev-profile .ev-empty p{color:var(--muted);margin:10px 0}
.ev-profile .ev-alert{position:absolute;bottom:76px;left:18px;right:18px;background:var(--rose);color:var(--bad);padding:12px;border-radius:9px;box-shadow:0 6px 22px #142f5a15}
@media(prefers-color-scheme:dark){
 dialog.evalview:has(.ev-profile){--ink:#f1f5ff;--muted:#bdcae0;--sub:#a9b9d1;--line:#344154;--paper:#172131;--bg:#202d40;--rail:#121b2a;--stroke:#758aab;--track:#344662;--blue:#8bacff;--tint:#213862;--splash:#1d304f;--rose:#462637;--bad:#ff9eb0;--mint:#113b38;--good:#72e5c9}
}
@media(max-height:745px){
 .ev-profile .ev-overview{padding:14px 20px}
 .ev-profile .ev-gauge{width:82px}
 .ev-profile .ev-block-title{margin:14px 0 8px}
 .ev-profile .ev-note{padding:8px 0}
 .ev-profile .ev-plot{height:110px}
 .ev-profile .ev-setting{padding:13px 0}
 .ev-profile .ev-history{padding:9px 7px}
}
@media(max-width:790px){
 .evalview article.ev-profile{grid-template-columns:1fr;grid-template-rows:auto minmax(0,1fr)}
 .ev-profile aside{padding:12px 16px 0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:10px;align-items:center;border:0;border-bottom:1px solid var(--line)}
 .ev-profile .ev-brand{padding:0;font-size:16px}
 .ev-profile nav{grid-column:1/-1;display:flex}
 .ev-profile nav button{justify-content:center;flex:1;padding:8px 2px;font-size:13px;gap:4px;border-radius:7px 7px 0 0}
 .ev-profile aside select{justify-self:end;margin-right:40px;max-width:min(145px,calc(100% - 40px));height:32px;padding:4px}
 .ev-profile aside>small,.ev-profile .ev-quota{display:none}
 .evalview:has(.ev-profile)>header{top:12px;right:12px}
 .ev-profile .ev-head{padding:12px 16px}
 .ev-profile .ev-head h2{font-size:18px}
 .ev-profile .ev-scroll{padding:0 16px 12px}
 .ev-profile .ev-footer{padding:12px 16px}
}
@media(min-width:791px){.ev-profile .ev-mobile{display:none}}
@media(max-width:560px){
 dialog.evalview:has(.ev-profile){height:94dvh}
 .ev-profile .ev-head{flex-wrap:wrap;gap:5px}
 .ev-profile .ev-head small{width:100%;order:4;white-space:normal}
 .ev-profile .ev-overview{flex-wrap:wrap;padding:12px;gap:10px}
 .ev-profile .ev-gauge{width:68px}.ev-profile .ev-gauge strong{font-size:17px}
 .ev-profile .ev-overview h3{font-size:17px}
 .ev-profile .ev-summary{max-width:none;padding:10px 0 0;border:0;border-top:1px solid var(--track);width:100%;display:flex;justify-content:space-between}
 .ev-profile .ev-summary .ev-flex{gap:4px;font-size:12px}
 .ev-profile .ev-case-label{flex-direction:column;gap:0}
 .ev-profile .ev-case>summary,.ev-profile .ev-case>div:first-child{gap:6px}
 .ev-profile .ev-pair{gap:6px}
 .ev-profile .ev-pair i,.ev-profile .ev-history>small,.ev-profile .ev-chart .ev-legend .ev-icon{display:none}
 .ev-profile .ev-note{grid-template-columns:65px minmax(0,1fr);gap:4px}
 .ev-profile .ev-note small{grid-column:1/-1}.ev-profile .ev-note span{grid-column:2}
 .ev-profile .ev-opts{gap:6px}.ev-profile .ev-opts button{padding:8px;font-size:12px}
 .ev-profile .ev-opts button:after{right:8px;top:10px}
 .ev-profile .ev-opts small{display:none}
 .ev-profile .ev-setting input{width:76px}
 .ev-profile .ev-footer{gap:6px;flex-wrap:nowrap}
 .ev-profile .ev-footer small{font-size:11px;max-width:58%}
 .ev-profile .ev-footer button{padding:8px 10px;flex:none}
 .ev-profile .ev-history{grid-template-columns:1.6fr 1fr 1fr 12px;font-size:12px}
 .ev-profile .ev-axis small{font-size:10px}
 .ev-profile .ev-mobile{display:block}
 .ev-profile .ev-chart{padding:10px}
 .ev-profile .ev-chart select{max-width:45%}
}
@media(prefers-reduced-motion:no-preference){
 .ev-profile button{transition:background-color .14s,border-color .14s}
 .ev-profile .ev-scroll{animation:evEnter .16s ease-out}
 @keyframes evEnter{from{opacity:.65;transform:translateY(2px)}}
}

.ev-profile aside{overflow:auto;gap:15px;scrollbar-width:thin}
.ev-profile nav{gap:3px}
.ev-profile nav small{margin:8px 0 4px;color:var(--sub)}
.ev-profile nav small:nth-of-type(2){margin-top:13px}
.ev-profile nav button{padding:9px 12px}
.ev-profile .ev-workspace{padding-bottom:22px}
.ev-workspace .ev-tools{justify-content:flex-start;flex-wrap:wrap;gap:10px;margin:14px 0}
.ev-workspace .ev-tools select{flex:1;max-width:none;min-width:120px}
.ev-workspace .ev-switch{display:flex;width:max-content;gap:4px;background:var(--bg);padding:4px;border-radius:11px;margin-bottom:16px}
.ev-workspace .ev-switch button{border:0;padding:6px 17px;background:transparent;color:var(--muted)}
.ev-workspace .ev-switch .active{background:var(--paper);font-weight:600;color:var(--blue);box-shadow:0 1px 4px #142d5520}
.ev-workspace .ev-start{padding:32px;max-width:470px;margin:6% auto;text-align:center;color:var(--blue)}
.ev-profile .ev-start h3{font-size:21px;line-height:1.4;color:var(--ink);margin:14px 0 8px}
.ev-profile .ev-start p{color:var(--muted);margin:0 auto 22px;max-width:345px;line-height:1.8}
.ev-workspace .ev-tools[hidden]{display:none}
.ev-workspace .ev-tools input{flex:1;min-width:100px}
.ev-workspace .ev-result h3.ev-scoreline{font-size:22px;margin:5px 0 14px;color:var(--blue)}
.ev-workspace .ev-transition{padding:10px 0;border-top:1px solid var(--line)}
.ev-workspace .ev-transition span{flex:1;min-width:0}
.ev-workspace .ev-transition b{font-variant-numeric:tabular-nums}
.ev-workspace .ev-entry{padding:16px 0;border-top:1px solid var(--line)}
.ev-workspace .ev-prompt{margin:8px 0;line-height:1.7;white-space:pre-wrap}
.ev-workspace .ev-tags{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}
.ev-tags span{color:var(--blue);background:var(--tint);padding:4px 9px;border-radius:6px;font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}
.ev-profile .ev-workspace label{display:flex;gap:8px;align-items:center;font-size:13px;cursor:pointer;margin:6px 0}
.ev-workspace input[type=checkbox]{accent-color:var(--blue);width:16px;height:16px}
.ev-workspace>input,.ev-workspace textarea{width:100%;border:1px solid var(--line);border-radius:8px;background:var(--paper);color:var(--ink);padding:9px 12px}
.ev-workspace textarea{margin:5px 0;min-height:75px;resize:vertical;font:inherit}
.ev-workspace .ev-fold{border-top:1px solid var(--line);padding:13px 0;margin:4px 0}
.ev-workspace summary{font-weight:550;color:var(--muted)}
.ev-workspace .ev-result{background:var(--splash);border-radius:12px;padding:14px 16px;margin-bottom:16px;line-height:1.7;font-size:13px;max-height:260px;overflow:auto;white-space:pre-wrap}
.ev-workspace .ev-result pre{margin-top:8px;line-height:1.9;font:inherit}
.ev-profile .ev-progress{position:absolute;inset:0;display:grid;place-content:center;background:color-mix(in srgb,var(--paper) 82%,transparent);color:var(--blue);z-index:1}
@media(max-width:790px){
.ev-profile nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;padding-bottom:5px}
.ev-profile nav small{display:none}
.ev-profile nav button{padding:6px 0;border-radius:7px;white-space:nowrap;font-size:12px}
.ev-workspace .ev-start{padding:10px;margin:14px auto}
.ev-profile .ev-footer{gap:6px}
.ev-profile .ev-footer button{padding:7px;font-size:13px}
}


.ev-profile .ev-lab .ev-switch{display:flex;gap:5px;border-bottom:1px solid var(--line);margin:0 0 18px}
.ev-lab .ev-switch button{background:transparent;border:0;border-bottom:2px solid transparent;color:var(--muted);border-radius:0;padding:8px 12px}
.ev-lab .ev-switch button.active{color:var(--blue);border-bottom-color:var(--blue);font-weight:650}
.ev-lab>select{width:100%;max-width:none;margin:0 0 16px;font-size:15px;font-weight:600;background:var(--splash);padding:11px 13px}
.ev-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 18px}
.ev-fields .ev-wide{grid-column:1/-1}
.ev-fields label small{margin-bottom:5px;font-weight:500}
.ev-fields label :is(select,input):not([type=checkbox]){width:100%;max-width:none;min-height:39px;font-weight:500}
.ev-fields label.ev-tick{display:flex;align-items:center;gap:9px;font-size:13px;font-weight:500;cursor:pointer}
.ev-fields input[type=checkbox]{width:16px;height:16px;accent-color:var(--blue);flex:none}
.ev-fields input:disabled{color:var(--muted);background:var(--bg)}
.ev-lab .ev-fold{padding:15px 0;color:var(--muted)}
.ev-lab .ev-fold small{margin-top:8px}
.ev-lab .ev-confirm,.ev-lab .ev-verdict{padding:17px 20px;margin-bottom:18px;border-radius:14px;background:var(--splash);overflow-wrap:anywhere}
.ev-lab .ev-confirm p,.ev-lab .ev-verdict pre{margin:9px 0;line-height:1.7;white-space:pre-wrap;font-size:13px}
.ev-lab .ev-verdict pre{max-height:185px;overflow:auto}
.ev-lab .ev-measure{font-size:12px;border-top:1px solid var(--track);margin-top:8px;padding-top:8px;font-variant-numeric:tabular-nums}
.ev-lab .ev-measure span{flex:1}
.ev-lab .ev-measure b{font-weight:500}
@media(min-width:791px){.ev-profile aside{gap:10px;padding:20px 12px 14px}.ev-profile nav button{padding:7px 11px}.ev-profile nav small{margin:6px 0 2px}.ev-profile nav small:nth-of-type(2){margin-top:8px}}
@media(max-width:560px){.ev-fields{grid-template-columns:1fr}.ev-lab .ev-switch button{padding:8px 6px;font-size:12px}.ev-lab .ev-measure{flex-wrap:wrap}}
.ev-profile aside{overflow:auto}
@media(min-width:791px){.ev-profile nav button{padding:6px 10px}.ev-profile nav{gap:2px}.ev-profile aside{padding:16px 12px;gap:8px}.ev-profile nav small{margin-top:6px}}
.ev-insight{display:flex;flex-direction:column;gap:15px}
.ev-insight>*{flex:none}
.ev-insight :is(p,small){display:block}
.ev-insight p{color:var(--muted);font-size:13px;line-height:1.8;margin:6px 0 12px}
.ev-insight .ei-intro{display:flex;align-items:center;justify-content:space-between;gap:16px;background:radial-gradient(ellipse at right bottom,#00b39415,transparent 57%),linear-gradient(118deg,var(--splash),var(--tint));border:1px solid var(--track);padding:28px 30px;border-radius:18px}
.ei-intro h2{margin:10px 0 6px;font-size:25px}
.ei-intro small{letter-spacing:2px;color:var(--blue);font-weight:650}
.ei-intro p{max-width:380px;margin-bottom:18px}
.ei-art{width:30%;max-width:185px;color:var(--blue);flex:none}
.ev-insight .ei-ctrl{justify-content:flex-start;flex-wrap:wrap;margin:10px 0 4px}
.ei-grid,.ei-tags,.ei-numbers{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.ei-card,.ei-numbers{border-radius:15px;padding:17px 19px;background:var(--paper);border:1px solid var(--line);box-shadow:0 2px 6px #18356405}
.ei-card h3{margin-bottom:7px}.ei-grid>.ei-card{min-width:0}.ev-insight .ev-fold{margin-top:0}.ev-insight .ei-case small{margin-top:4px}.ev-insight .ei-card button{margin-top:6px}.ev-insight .ei-card .ei-ctrl button{margin-top:0}.ev-insight .ei-intro h2{margin:10px 0 6px}
.ei-card>.ev-flex+.ev-flex{margin-top:10px}
.ei-numbers{grid-template-columns:repeat(4,minmax(0,1fr));background:var(--splash);gap:10px}
.ei-numbers>div+div{border-left:1px solid var(--track);padding-left:18px}
.ei-numbers strong{font-size:24px;letter-spacing:-.5px;font-weight:650}
.ei-numbers>div:nth-child(2) strong{color:var(--blue)}
.ei-sample{background:var(--tint);color:var(--blue);border-radius:12px;padding:9px 15px}
.ei-days{display:flex;align-items:end;gap:2px;height:108px;border-bottom:1px solid var(--line);margin:12px 0 5px;background:repeating-linear-gradient(0deg,transparent 0 35px,var(--line) 35px 36px)}
.ei-days div{flex:1;background:var(--track);display:flex;align-items:end;border-radius:4px 4px 0 0;overflow:hidden}
.ei-days i{background:var(--blue);width:100%}
.ei-tags{gap:7px}
.ei-tags>div{background:var(--bg);border-radius:8px;padding:9px}
.ei-radar{display:grid;grid-template-columns:1.2fr 1fr;align-items:center;gap:12px;margin:7px 0}
.ev-insight svg{display:block;width:100%;max-height:170px}
.ei-line{padding:12px 0}
.ei-case{border-top:1px solid var(--line);padding-top:10px;margin-top:10px}
.ei-pill{font-size:12px;border-radius:7px;background:var(--tint);padding:4px 9px;color:var(--blue);white-space:nowrap}
@media(max-width:670px){.ei-grid{grid-template-columns:1fr}.ei-art{display:none}.ei-numbers{padding:12px;grid-template-columns:repeat(2,minmax(0,1fr))}.ei-numbers>div:nth-child(3){border:0;padding:0}.ev-insight .ei-intro{padding:18px}.ev-insight .ei-card{padding:14px}.ei-card>.ev-flex{flex-wrap:wrap}.ev-insight .ei-case{align-items:start}}
.ev-profile .ex-quick{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}
.ev-profile .ex-quick button{min-width:0;border-radius:12px;font-weight:570;font-size:13px;display:flex;align-items:center;justify-content:center;gap:9px;flex-direction:column-reverse;padding:12px 4px;background:var(--paper)}
.ev-profile .ex-quick button:hover{border-color:var(--blue);color:var(--blue);background:var(--splash)}
.ex-quick .ev-icon{background:var(--tint);color:var(--blue);width:32px;height:32px;border-radius:10px}
.ex-quick button:nth-child(2n) .ev-icon{background:var(--mint);color:var(--good)}
.ex-quick button:nth-child(3n) .ev-icon{background:#8963e519;color:#9270ec}
.ev-profile .ev-lab.ex-body .ev-switch{overflow:auto;scrollbar-width:thin;white-space:nowrap;margin:0 0 16px}
.ev-profile .ex-body .ev-switch button{font-size:14px;font-weight:560;padding:7px 13px 11px}
.ev-profile .ex-body .ev-fields{margin:16px 0;gap:12px 16px}
.ev-profile .ex-body .ev-fields small{display:block}
.ev-profile .ex-body textarea{resize:vertical;font:13px/1.55 Consolas,monospace;min-height:86px;color:var(--ink);background:var(--paper);border:1px solid var(--line);border-radius:9px;width:100%;padding:9px}
.ev-profile .ex-hero,.ev-profile .ex-lead{background:linear-gradient(110deg,var(--splash),var(--tint));border:1px solid var(--track);border-radius:14px;padding:18px 21px}
.ev-profile .ex-hero h3{font-size:17px}
.ev-profile .ex-note{font-size:13px;line-height:1.7;color:var(--muted);margin:6px 0 0}
.ev-profile .ex-search{display:flex;gap:9px;margin:13px 0}
.ev-profile .ex-search input{flex:1;font-size:14px;padding:10px 14px}
.ev-profile .ex-pills,.ex-body .ex-pills{display:flex;gap:7px;flex-wrap:wrap;justify-content:flex-start}
.ev-profile .ex-pills button{background:var(--paper);font-size:12px;border-radius:18px;color:var(--muted);padding:4px 11px}
.ev-profile .ex-pills button:hover,.ev-profile .ex-pills button.chosen{color:var(--blue);background:var(--tint);border-color:var(--blue)}
.ev-profile .ex-pills button.chosen:before{content:"✓ ";font-weight:700}
.ex-choice{border-top:1px solid var(--line);padding-top:14px}
.ex-choice .ex-pills,.ex-body .ex-pair{margin:10px 0 16px}
.ev-profile .ex-lead{display:flex;align-items:center;justify-content:space-between;gap:16px}
.ex-lead>strong{color:var(--blue);font-size:33px;font-weight:650;letter-spacing:-1px}
.ex-lead h2{margin-top:6px;font-size:20px}
.ex-table{overflow:auto;border:1px solid var(--line);border-radius:14px;margin:14px 0 6px}
.ex-rank{display:grid;grid-template-columns:1.65fr .8fr 1fr 1fr 1fr 1fr;gap:6px;padding:13px 15px;min-width:640px;align-items:center;border-top:1px solid var(--line);font-size:13px}
.ex-rank span:not(:first-child){text-align:right}
.ex-rank.ex-key{color:var(--muted);background:var(--bg);border:0;font-size:12px;padding-block:10px}
.ex-rank.ex-win{color:var(--good);background:var(--mint);font-weight:650}
.ex-goals{display:grid;grid-template-columns:repeat(4,1fr);margin:14px 0;gap:9px}
.ex-goals div{padding:11px 13px;background:var(--bg);border-radius:11px}
.ex-goals b,.ex-body small{display:block}
.ex-goals b{font-size:13px;margin-top:3px}
.ex-body .ev-fold{margin-top:10px}
.ex-apply{justify-content:flex-start!important;gap:12px;padding:12px 0}
.ex-apply select{max-width:235px;width:100%}
.ev-insight .ex-lead{padding:16px 18px}
.ev-insight .ex-lead p{margin:5px 0}
.ev-insight .ex-lead button{white-space:nowrap}
.ev-profile .ex-dash{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
.ex-dash>div{padding:13px 15px;border:1px solid var(--line);border-radius:14px}
.ex-dash strong{font-size:23px;display:block;margin:5px 0;letter-spacing:-.5px}
.ex-dash>div:first-child{background:var(--splash);border-color:var(--track);color:var(--blue)}
.ev-profile .ex-dash small{font-size:12px;color:var(--muted)}
@media(max-width:790px){.ev-profile .ex-quick{grid-template-columns:repeat(3,1fr)}.ev-profile .ex-quick button{flex-direction:row-reverse}.ex-goals,.ev-profile .ex-dash{grid-template-columns:repeat(2,minmax(0,1fr))}.ev-profile .ex-body .ev-switch button{font-size:12px;padding:7px}.ev-profile .ex-lead{flex-wrap:wrap}}

.ev-profile .ag-space{display:grid;gap:17px;align-content:start}
.ev-profile .ag-space h3{font-size:16px}
.ev-profile .ag-top{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.ev-profile .ag-top small{font-size:13px}
.ev-profile .ag-sheet{border:1px solid var(--line);border-radius:13px;overflow:hidden}
.ev-profile .ag-space .ev-fields{margin:0}
.ev-profile .ag-space .ev-fold{padding:13px 0;margin:0;border-bottom:1px solid var(--line)}
.ag-space .ev-fold summary{cursor:pointer;color:var(--ink);font-weight:550}
.ag-space .ev-code{white-space:pre-wrap;overflow-wrap:anywhere;max-height:210px;overflow:auto}
.ag-space .ag-checks{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:13px;overflow:hidden}
.ev-profile .ag-checks button{padding:15px;display:flex;align-items:center;text-align:left;gap:12px;background:var(--paper);border:0;border-radius:0}
.ev-profile .ag-checks button:hover{background:var(--splash)}
.ag-checks b{display:block;font-size:14px;margin-bottom:2px}
.ag-checks i{display:grid;place-items:center;width:20px;height:20px;border:1px solid var(--stroke);border-radius:6px;font-style:normal;flex:none}
.ag-checks .ag-on i{color:white;background:var(--blue);border-color:var(--blue)}
.ag-checks button:focus-visible{outline-offset:-3px}
.ag-space .ag-rank{display:grid;grid-template-columns:1.65fr 1fr 1fr 1fr .9fr .9fr;gap:8px;align-items:center;text-align:right;font-size:13px;padding:14px 16px;border-bottom:1px solid var(--line);min-width:610px}
.ag-space .ag-rank:last-child{border:0}
.ag-space .ag-rank:first-child{background:var(--bg);color:var(--muted);padding-block:9px}
.ag-space .ag-rank span:first-child{text-align:left;font-weight:600}
.ag-space .ag-rank:not(:first-child)>span:nth-child(2){font-weight:670;color:var(--blue);font-size:16px}
.ag-space .ag-scroll{overflow:auto}
.ag-space .ag-dot{display:inline-block;width:9px;height:9px;border-radius:3px;margin:0 7px 1px 0;background:var(--blue)}
.ag-space .ag-c1{background:#0ca28a}.ag-space .ag-c2{background:#9565cf}.ag-space .ag-c3{background:#d6872b}
.ag-space .ag-ability{display:grid;grid-template-columns:minmax(75px,16%) 1fr;align-items:center;gap:12px;padding-block:10px;border-bottom:1px solid var(--line);font-size:13px}
.ag-space .ag-ability:last-child{border-bottom:0}
.ag-space .ag-lane{display:grid;grid-template-columns:1fr 52px;align-items:center;gap:12px;color:var(--muted);font-size:12px;text-align:right}
.ag-lane .ag-track{height:8px;background:var(--bg);border-radius:3px;overflow:hidden}
.ag-track .ag-dot{display:block;height:100%;margin:0}
.ag-space .ag-grid{padding:4px 17px}
.ag-space .ag-hint{border-left:3px solid var(--blue);padding:11px 14px;background:var(--splash);line-height:1.7;font-size:13px;color:var(--muted)}
.ag-space .ag-link{border:none;background:var(--tint);color:var(--blue);font-weight:550}
.ag-space .ag-legend{display:flex;gap:14px;align-items:center;font-size:12px;color:var(--muted);flex-wrap:wrap}
.ag-space .ag-legend span{display:inline-flex;align-items:center}
.ag-space .ag-list{min-width:0}
.ag-space .ag-list p{padding:9px 0;user-select:text}
.ag-space .ag-list summary{font-size:13px}
.ev-profile .ag-entry{border-color:var(--track);color:var(--blue);font-weight:600;background:var(--splash)}
@media(max-width:580px){.ag-space .ag-checks{grid-template-columns:1fr}.ev-profile .ag-checks button{padding:10px}.ev-profile .ag-space{gap:12px}.ag-space .ag-grid{padding-inline:10px}.ag-space .ag-ability{gap:8px}.ag-space .ag-lane{gap:5px;grid-template-columns:1fr 34px}.ag-space .ag-track{height:7px}.ev-profile .ag-entry{padding-inline:6px}}
`
// All glyph paths are constant. Report fields are inserted only as text.
const glyphs = {
  'Agent 评测': 'M4 7h16v13H4zM12 7V3M10 3h4M8 12v2m8-2v2m-7 3h6M1 11v5m22-5v5',
  评测实验室: 'M12 2 14.4 9.6 22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4zM19 2v5M16.5 4.5h5',
  评测总览: 'M3 4h7v9H3zM14 4h7v5h-7zM3 17h7v3H3zM14 13h7v7h-7z',
  可信度: 'M12 2l9 4v5q0 6-9 11-9-5-9-11V6zM8 11l3 3 5-6',
  被动评测: 'M2 12q10-16 20 0-10 16-20 0zM9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  'A/B 实验': 'M9 3h6m-5 0v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3M8 13h8',
  数据工具: 'M4 5a8 3 0 1 0 16 0 8 3 0 1 0-16 0M4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0',
  'CI 门禁': 'M12 3l8 3v6q0 6-8 10-8-4-8-10V6zM8 12l3 3 5-6',
  纠正记录: 'M4 4h16v13H9l-5 4zM8 10l3 3 5-6',
  测试集: 'M8 5H4v16h16V5h-4M8 3h8v4H8zM8 12h8M8 16h6',
  评测报告: 'M5 3h10l4 4v14H5zM14 3v6h5M9 16v-3m5 3v-5',
  诊断结果: 'M3 12h4l3-8 4 16 3-8h4',
  历史趋势: 'M3 4v16h18M6 14l5-5 4 3 6-7',
  持续检测: 'M21 12a9 9 0 1 1-9-9M12 7a5 5 0 1 0 5 5M12 12l8-8',
  refresh: 'M20 6v5h-5M4 18v-5h5M20 11a8 8 0 0 0-14-4M4 13a8 8 0 0 0 14 4',
  up: 'M4 17l7-7 4 4 6-8M15 6h6v6',
  down: 'M4 7l7 7 4-4 6 8M15 18h6v-6',
  error: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 8v5M12 16v.1',
  same: 'M5 9h14M5 15h14',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  expand: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  run: 'M5 6v5h5M5 11a8 8 0 1 1 2 7',
  manual: 'M4 3l6 17 3-7 7-3zM13 13l7 7',
  change: 'M5 3v12m0 0a3 3 0 1 0 0 6 3 3 0 1 0 0-6M8 18c9 0 9-4 9-9M17 9a3 3 0 1 0 0-6 3 3 0 1 0 0 6',
  interval: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l4 2',
  evidence: 'M6 3h8l5 5v13H6zM14 3v5h5M9 12h7M9 16h5',
}
const factorLabels = new Map([
  ['agent-instructions.disabled', '项目指令开关'],
  ['tool-skill.disabled', 'Skill 工具开关'],
  ['system-prompt.personaPrefix', '系统提示词前缀'],
  ['agent-default-model.model', '默认模型'],
])
function profilePanel(body, add, initial, request, execute) {
  body.className = 'ev-profile'
  let page = initial.insights ? '评测总览' : initial.names.length ? '诊断结果' : '纠正记录',
    data = initial,
    ability = '',
    pending = false,
    timer
  const date = (at) => new Date(at).toLocaleString('zh-CN', { hour12: false })
  const pct = (n) => (n === null ? '—' : n + '%')
  const modes = { manual: '仅手动', change: '候选补丁变化', interval: '定时检测' }
  const actions = {
    manual: '手动复测',
    change: '配置变化',
    interval: '定时检测',
    cli: '命令行',
    import: '历史导入',
  }
  const el = (parent, tag, text = '', cls = '') => {
    const e = add(parent, tag, text)
    e.className = cls
    return e
  }
  const row = (parent, cls = '') => el(parent, 'div', '', 'ev-flex ev-actions ' + cls)
  const small = (parent, text) => el(parent, 'small', text)
  const btn = (parent, title, click, cls = '') => {
    const b = el(parent, 'button', title, cls)
    b.onclick = () => {
      if (!pending) click()
    }
    return b
  }
  const select = (parent, items, value, onchange) => {
    const s = el(parent, 'select')
    for (const [v, t] of items) el(s, 'option', t).value = v
    s.value = value
    s.onchange = () => onchange(s.value)
    return s
  }
  async function load(cmd) {
    clearTimeout(timer)
    pending = true
    try {
      data = JSON.parse(await request(cmd))
      render()
    } catch (e) {
      const alert = row(body, 'ev-alert')
      el(alert, 'div', e.message, 'ev-red')
      btn(alert, '刷新档案', () => load('show ' + data.name))
    } finally {
      pending = false
    }
  }
  const icon = (parent, key, size = 18) => {
    const node = el(parent, 'span', '', 'ev-icon')
    node.innerHTML =
      '<svg aria-hidden="true" width="' +
      size +
      '" height="' +
      size +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="' +
      glyphs[key] +
      '"/></svg>'
    return node
  }
  const work = {
    source: '',
    selected: new Set(),
    notice: '',
    output: '',
    suite: '',
    report: '',
    baseline: '',
    mode: '本次会话',
    trials: '1',
  }
  const json = async (op) => JSON.parse(await execute('work ' + op))
  const generated = (prefix) => '@' + prefix + '-' + Date.now().toString(36)
  async function task(action) {
    if (pending) return
    pending = true
    work.notice = ''
    work.output = ''
    const status = el(body, 'div', '处理中…', 'ev-progress')
    status.role = 'status'
    try {
      await action()
    } catch (error) {
      work.notice = error.message
      work.confirm = null
    } finally {
      pending = false
      render()
    }
  }
  async function catalog() {
    work.catalog = await json('catalog')
    const { suites, reports, model } = work.catalog
    if (!suites.includes(work.suite)) work.suite = suites.at(-1) || ''
    if (!reports.includes(work.report)) work.report = reports.at(-1) || ''
    if (!reports.includes(work.baseline)) work.baseline = reports[0] || ''
    work.model ??= model
    if (work.suite && page === '测试集') {
      work.set = null
      work.set = await json('suite ' + work.suite)
    }
  }
  async function inbox(n) {
    const history = work.mode === '历史会话'
    const op = history ? 'review ' + work.source : 'inbox'
    const result = await json(op + ' ' + n)
    work.inbox = result
  }
  async function saved(command, label) {
    await execute(command)
    work.suite = label
    work.selected.clear()
    page = '测试集'
    work.set = null
    work.catalog = null
    await catalog()
    work.output = '已保存 ' + label + '，可直接导出或开始评测。'
  }
  function workspace(main) {
    const heading = el(main, 'div', '', 'ev-head ev-flex')
    el(heading, 'h2', page)
    const correction = page === '纠正记录'
    const history = work.mode === '历史会话'
    const content = el(main, 'div', '', 'ev-scroll ev-workspace')
    const foot = row(main, 'ev-footer')
    const act = (p, title, fn, cls = '') => btn(p, title, () => task(fn), cls)
    const refresh = async () => {
      work.confirm = null
      await catalog()
      if (correction) {
        work.selected.clear()
        if (work.mode === '历史会话') work.sources = await json('sources')
        if (work.mode === '本次会话' || work.source) await inbox(1)
      }
    }
    const reload = act(heading, '', refresh, 'ev-iconbutton')
    reload.title = reload.ariaLabel = '刷新工作台'
    icon(reload, 'refresh')
    const options = (p, items, value, title, fn) => {
      const field = select(
        p,
        items.map((n) => [n, n]),
        value,
        fn,
      )
      field.ariaLabel = title
      return field
    }
    const field = (p, title, value) => {
      const input = el(p, 'input')
      input.ariaLabel = title
      input.placeholder = title
      input.value = value
      return input
    }
    const message = (p, text, cls = '') => el(p, 'div', text, 'ev-banner ' + cls)
    const headline = (text) => el(content, 'h3', text, 'ev-block-title')
    const rules = (p, c) => {
      el(p, 'p', c.prompt, 'ev-prompt')
      const tags = el(p, 'div', '', 'ev-tags')
      for (const check of c.checks)
        el(
          tags,
          'span',
          [work.catalog.rules[check.kind], check.path, check.value].filter(Boolean).join(' · '),
        )
      if (c.files && Object.keys(c.files).length) el(p, 'pre', JSON.stringify(c.files, null, 2), 'ev-code')
    }
    if (work.notice) message(content, work.notice, 'ev-red').role = 'alert'
    if (work.output) {
      const result = el(content, 'div', '', 'ev-result')
      const rates = work.output.match(/有效试验通过率 (\d+\.\d+%)[^\n]*?→ (\d+\.\d+%)/)
      if (rates) {
        small(result, '有效试验通过率')
        el(result, 'h3', rates[1] + '  →  ' + rates[2], 'ev-scoreline')
        for (const [, status, id, ratio, reason] of work.output.matchAll(
          /^(疑似退化|表现改善|稳定通过|表现波动|无法判断|持续失败) +([\w-]+) +(\d+\/\d+ → \d+\/\d+)\r?\n +(.+)$/gm,
        )) {
          const line = row(result, 'ev-transition')
          el(
            line,
            'strong',
            status,
            status === '疑似退化' ? 'ev-red' : status === '表现改善' ? 'ev-green' : '',
          )
          el(line, 'span', reason).title = id
          el(line, 'b', ratio)
        }
        const details = el(result, 'details')
        el(details, 'summary', '完整结果与执行说明')
        el(details, 'pre', work.output)
      } else {
        const parts = work.output.split('\n')
        el(result, 'strong', parts.shift())
        if (parts.length) el(result, 'pre', parts.join('\n'))
      }
    }
    if (!correction && !work.catalog) {
      act(content, '重新加载', refresh)
      return
    }
    if (correction) {
      const switches = el(content, 'div', '', 'ev-switch')
      for (const mode of ['本次会话', '历史会话'])
        btn(
          switches,
          mode,
          () => {
            work.mode = mode
            work.inbox = null
            work.source = ''
            work.selected.clear()
            task(refresh)
          },
          mode === work.mode ? 'active' : '',
        )
      if (history && work.sources) {
        const { scopes, archives } = work.sources
        const strip = row(content, 'ev-tools')
        const scope = select(
          strip,
          [['', '选择会话目录'], ...scopes.map((s) => [s.name, s.path === '.' ? '全部会话目录' : s.path])],
          work.scope || '',
          () => {
            work.scope = scope.value
            scan.disabled = !scope.value
          },
        )
        scope.ariaLabel = '会话目录'
        const scan = act(strip, '扫描并归档', async () => {
          const key = scope.value
          const result = await execute('work scan ' + key)
          work.sources = await json('sources')
          work.source = key
          work.inbox = null
          await inbox(1)
          work.output = result.split('\n').slice(0, -1).join('\n')
        })
        scan.disabled = !scope.value
        small(content, '仅在本机扫描所选目录及子目录。再次扫描时复用未变更的记录。')
        if (archives.length) {
          const group = row(content, 'ev-tools')
          el(group, 'b', '历史库')
          select(
            group,
            [
              ['', '打开已保存的历史库'],
              ...archives.map((n) => [n, scopes.find((s) => s.name === n)?.path || n]),
            ],
            work.source,
            (v) => {
              task(async () => {
                work.source = v
                work.inbox = null
                if (v) await inbox(1)
              })
            },
          ).ariaLabel = '历史库'
          if (work.source)
            act(
              group,
              '发布已通过用例',
              () => {
                const label = generated('suite')
                return saved('publish @' + work.source + ' ' + label, label)
              },
              'primary',
            )
        }
      }
      if (!work.inbox) {
        if (!history) {
          const start = el(content, 'div', '', 'ev-start')
          icon(start, '纠正记录', 34)
          el(start, 'h3', '把一次纠正，留作下次测试')
          el(start, 'p', '自动找出会话里没有遵守的要求。审核原文与检查规则后，再保存到个人库。')
          act(start, '扫描本次会话', refresh, 'primary')
        }
        small(foot, '本地处理 · 不调用模型')
        act(foot, '查看离线示例', async () => {
          work.output = await execute('demo')
        })
        return
      }
      const { items, total, page: n, pages } = work.inbox
      const bar = row(content, 'ev-block-title')
      el(bar, 'h3', total + ' 条候选')
      small(bar, '第 ' + n + ' / ' + pages + ' 页')
      if (!total) message(content, '没有找到符合条件的纠正记录。可以切换到其他会话，或扫描历史目录。')
      for (const c of items) {
        const item = el(content, 'div', '', 'ev-entry')
        const title = row(item)
        if (history) {
          const states = { pending: '待审核', approved: '已通过', rejected: '已拒绝' }
          el(title, 'b', states[c.state], c.state === 'approved' ? 'ev-green' : '')
        } else {
          const label = el(title, 'label')
          const box = el(label, 'input')
          box.type = 'checkbox'
          box.checked = work.selected.has(c.id)
          box.onchange = () => {
            if (box.checked) work.selected.add(c.id)
            else work.selected.delete(c.id)
            updateSave()
          }
          el(label, 'span', '选为测试用例')
        }
        small(title, c.id)
        rules(item, c)
        if (history) {
          small(item, '纠正反馈 · ' + c.evidence[0].correction)
          const review = async (action) => {
            await execute('review @' + work.source + ' ' + c.id + ' ' + action)
            await inbox(n)
          }
          const tools = row(item, 'ev-tools')
          act(tools, '拒绝', () => review('reject'))
          act(tools, '通过', () => review('approve')).disabled = !c.checks.length
          const editor = el(item, 'details')
          el(editor, 'summary', c.checks.length ? '编辑任务与检查规则' : '请补充检查规则')
          const prompt = el(editor, 'textarea')
          prompt.ariaLabel = '任务原文'
          prompt.value = c.prompt
          const checks = el(editor, 'div')
          const drafts = []
          function appendRule(check) {
            const line = row(checks, 'ev-tools')
            const draft = { ...check }
            drafts.push(draft)
            el(line, 'span', work.catalog.rules[check.kind])
            for (const key of ['path', 'value']) {
              if (Object.hasOwn(check, key)) {
                const text = field(line, key === 'path' ? '虚拟文件名' : '目标文本', check[key])
                text.oninput = () => {
                  draft[key] = text.value
                }
              }
            }
            btn(line, '移除此规则', () => {
              drafts.splice(drafts.indexOf(draft), 1)
              line.hidden = true
            })
          }
          c.checks.forEach(appendRule)
          const addRule = select(
            editor,
            [['', '添加检查规则'], ...Object.entries(work.catalog.rules)],
            '',
            (kind) => {
              if (!kind) return
              const draft = { kind }
              if (['exact', 'contains', 'excludes', 'file-equals'].includes(kind)) draft.value = ''
              if (kind === 'file-equals') draft.path = ''
              appendRule(draft)
              addRule.value = ''
            },
          )
          addRule.ariaLabel = '添加检查规则'
          act(editor, '保存并重新审核', () =>
            review('edit ' + JSON.stringify({ prompt: prompt.value, checks: drafts })),
          )
        }
      }
      const pager = el(foot, 'div', '', 'ev-flex')
      act(pager, '上一页', () => inbox(n - 1)).disabled = n === 1
      act(pager, '下一页', () => inbox(n + 1)).disabled = n === pages
      let saveButton
      function updateSave() {
        saveButton.textContent = '保存为测试集 · ' + work.selected.size
        saveButton.disabled = !work.selected.size
      }
      if (!history) {
        saveButton = act(
          foot,
          '',
          () => {
            const label = generated('suite')
            return saved(['approve', label, ...work.selected].join(' '), label)
          },
          'primary',
        )
        updateSave()
      } else small(foot, '仅发布已通过的用例')
      return
    }
    const { suites, reports, dashboards, benchmarks } = work.catalog
    if (page === '测试集') {
      if (!suites.length) {
        headline('还没有测试集')
        small(content, '从会话中提取纠正记录，审核后保存到个人库。')
        btn(
          foot,
          '去提取纠正记录',
          () => {
            page = '纠正记录'
            render()
          },
          'primary',
        )
        return
      }
      const bar = row(content, 'ev-tools')
      options(bar, suites, work.suite, '选择测试集', (s) =>
        task(async () => {
          work.confirm = null
          const set = await json('suite ' + s)
          work.suite = s
          work.set = set
        }),
      )
      if (!work.set) return
      const cases = work.set.cases
      if (work.set.audit) {
        const a = work.set.audit
        const box = el(content, 'details', '', 'ev-fold')
        el(
          box,
          'summary',
          '用例体检 · ' +
            a.distinct +
            ' 个独立任务 · ' +
            a.kinds +
            ' 类规则 · ' +
            a.issues.length +
            ' 项提醒',
        )
        for (const issue of a.issues) el(box, 'p', issue.id + ' · ' + issue.reason)
        small(box, '检查重复任务、规则冲突、答案提示与脱敏占位。运行前请确认原文和预期一致。')
      }
      small(bar, cases.length + ' 条用例 · @ 表示跨会话共享')
      const model = field(content, '提供方/模型', work.model)
      model.oninput = () => {
        work.model = model.value.trim()
      }
      const route = () => {
        if (!/^[^\s/]+\/\S+$/.test(work.model)) throw Error('请填写提供方/模型，或先在当前会话使用一次模型。')
        return work.model
      }
      const tools = row(content, 'ev-tools')
      el(tools, 'span', '每例次数')
      const trials = options(
        tools,
        ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
        work.trials,
        '每例次数',
        (v) => {
          work.trials = v
        },
      )
      const baseline = select(
        tools,
        [['', '新建基准报告'], ...reports.map((n) => [n, '按基准复测 · ' + n])],
        work.repeat || '',
        (v) => {
          work.repeat = v
          trials.disabled = !!v
        },
      )
      baseline.ariaLabel = '实测方式'
      trials.disabled = !!baseline.value
      if (work.confirm) {
        const { command, count, label, model: target } = work.confirm
        model.disabled = trials.disabled = baseline.disabled = true
        message(
          content,
          target +
            ' · 共 ' +
            count +
            ' 次试验，最多 ' +
            count * 4 +
            ' 次模型请求。将发送任务和虚拟工具返回值，可能产生费用。',
          'ev-red',
        )
        btn(foot, '取消', () => {
          work.confirm = null
          render()
        })
        act(
          foot,
          '确认调用模型',
          async () => {
            work.confirm = null
            const result = await execute(command)
            work.report = label
            work.repeat = ''
            work.output = result
            page = '评测报告'
            await catalog()
          },
          'primary',
        )
      } else {
        act(foot, '导出 Benchmark', async () => {
          work.output = await execute(
            'benchmark ' +
              work.suite +
              ' ' +
              generated('bench') +
              ' ' +
              route().split('/').slice(1).join('/'),
          )
        })
        act(
          foot,
          '准备实测',
          async () => {
            const target = route()
            const label = generated('run')
            const base = baseline.value
            const times = base
              ? Number(await execute('work trials ' + work.suite + ' ' + base))
              : Number(trials.value)
            const count = times * cases.length
            if (count > 100) throw Error('一次最多执行 100 个样本，请减少次数。')
            const command = base
              ? ['retest', work.suite, base, label, target]
              : ['run', work.suite, label, times, target]
            work.confirm = { command: command.join(' '), count, label, model: target }
          },
          'primary',
        )
        const merge = el(content, 'details', '', 'ev-fold')
        el(merge, 'summary', '合并测试集或保存到个人库')
        const choices = suites.map((n) => {
          const label = el(merge, 'label')
          const box = el(label, 'input')
          box.type = 'checkbox'
          box.checked = n === work.suite
          el(label, 'span', n)
          return { box, n }
        })
        act(merge, '去重并保存副本', () => {
          const src = choices.filter((i) => i.box.checked).map((i) => i.n)
          if (!src.length) throw Error('请至少选择一个测试集')
          const label = generated('merged')
          return saved(['merge', label, ...src].join(' '), label)
        })
      }
      headline('发送前核对')
      for (const c of cases) rules(el(content, 'div', '', 'ev-entry'), c)
      return
    }
    if (reports.length) {
      const bar = row(content, 'ev-tools')
      el(bar, 'b', '报告')
      options(bar, reports, work.report, '候选报告', (v) => {
        work.report = v
      })
      act(bar, '查看成绩', async () => {
        work.output = await execute('report ' + work.report)
      })
      if (reports.length > 1) {
        const pair = row(content, 'ev-tools')
        el(pair, 'b', '对照基准')
        options(pair, reports, work.baseline, '基准报告', (v) => {
          work.baseline = v
        })
        const compare = async (op) => {
          if (work.baseline === work.report) throw Error('请选择两份不同的报告。')
          const target = op === 'compare' ? '' : ' ' + generated('dashboard')
          work.output = await execute(op + ' ' + work.baseline + ' ' + work.report + target)
          if (target) await catalog()
        }
        act(pair, '比较变化', () => compare('compare'), 'primary')
        act(pair, '导出 HTML', () => compare('dashboard'))
      }
    } else {
      headline('还没有评测报告')
      small(content, '在测试集里运行一次实测，或先用离线示例查看对比结果。')
    }
    headline('本地文件')
    for (const [title, files] of [
      ['Benchmark', benchmarks],
      ['HTML 看板', dashboards],
    ]) {
      const item = el(content, 'details', '', 'ev-fold')
      el(item, 'summary', title + ' · ' + files.length)
      for (const name of files) el(item, 'p', name, 'ev-prompt')
    }
    act(content, '查看存储位置', async () => {
      work.output = await execute('list')
    })
    act(foot, '查看离线示例', async () => {
      work.output = await execute('demo')
    })
    act(foot, '导出示例看板', async () => {
      work.output = await execute('demo ' + generated('example'))
      await catalog()
    })
  }

  const advanced = {
    'A/B 实验': [
      ['ab', '新建对照'],
      ['archive', '导入历史'],
      ['tick', '检查到期任务'],
    ],
    'CI 门禁': [
      ['gate', '指标门禁'],
      ['regressionGate', '逐例回归门禁'],
    ],
    数据工具: [
      ['validate', '校验 Benchmark'],
      ['run', '运行 Benchmark'],
      ['provenance', '核验报告来源'],
      ['report', '导出评测报告'],
      ['compare', '对比评测报告'],
      ['segments', '按标签分析'],
      ['leaderboard', '生成排行榜'],
      ['dashboard', '生成 HTML 看板'],
      ['export', '导出逐轮 CSV'],
      ['import', '导入外部会话'],
      ['fixture', '离线模拟测试'],
      ['api', '通过已配置 API 实测'],
      ['reproduce', '复现历史评测'],
      ['rejudge', '用模型重新判分'],
    ],
  }
  const studio = { form: {} }
  const sendStudio = async (payload) =>
    JSON.parse(await execute('studio ' + encodeURIComponent(JSON.stringify(payload))))
  async function updateStudio() {
    studio.catalog = await sendStudio({ kind: 'catalog' })
  }
  function openStudio(title, kind = advanced[title][0][0]) {
    page = title
    studio.form = { kind }
    studio.result = null
    studio.catalog = null
    task(updateStudio)
  }
  function toolsPanel(main) {
    const { catalog: lib, form, result } = studio
    const { kind } = form
    const header = el(main, 'div', '', 'ev-head ev-flex')
    el(header, 'h2', page)
    const reload = btn(header, '', () => openStudio(page, kind), 'ev-iconbutton')
    reload.title = reload.ariaLabel = '刷新本地目录'
    icon(reload, 'refresh')
    const content = el(main, 'div', '', 'ev-scroll ev-lab')
    const foot = row(main, 'ev-footer')
    if (work.notice) el(content, 'div', work.notice, 'ev-banner ev-red').role = 'alert'
    if (!lib) return
    const setKind = (k) => openStudio(page, k)
    if (page === '数据工具') {
      select(content, advanced[page], kind, setKind).ariaLabel = '选择数据工具'
    } else {
      const strip = el(content, 'div', '', 'ev-switch')
      for (const [code, label] of advanced[page])
        btn(strip, label, () => setKind(code), code === kind ? 'active' : '')
    }
    const hasCost = ['ab', 'run', 'api', 'reproduce', 'rejudge', 'tick'].includes(kind)
    const titles = {
      ab: '预览执行计划',
      archive: '导入到档案',
      gate: '检查门禁',
      regressionGate: '检查回归',
      import: '导入日志',
    }
    const run = async (payload) => {
      studio.result = null
      const response = await sendStudio(payload)
      studio.result = response
      if (!response.token) {
        if (response.profile) data = JSON.parse(await request('show ' + response.profile))
        await updateStudio()
      }
    }
    if (result?.token) {
      const confirm = el(content, 'div', '', 'ev-confirm')
      icon(confirm, 'run', 24)
      el(confirm, 'h3', '核对本次执行')
      el(confirm, 'p', result.text)
      small(confirm, '仅运行你信任的配置。可能调用模型并产生费用，执行后会保留结果。')
      btn(foot, '返回调整', () => {
        studio.result = null
        render()
      })
      btn(foot, '确认执行', () => task(() => run({ ...form, token: result.token })), 'primary')
      return
    }
    if (result) {
      const output = el(content, 'div', '', 'ev-verdict')
      const line = row(output)
      const label = result.code === 2 ? '无法完成' : result.code ? '未通过' : '已完成'
      el(line, 'h3', label, result.code ? 'ev-red' : 'ev-green')
      if (result.profile)
        btn(line, '查看档案', () => {
          ability = ''
          page = '诊断结果'
          render()
        })
      if (result.gate) {
        for (const check of result.gate.checks) {
          const metric = row(output, 'ev-measure')
          const labels = new Map([
            ['completed trials', '已完成轮次'],
            ['unscored trials', '未评分轮次'],
            ['task success', '任务成功率'],
            ['tool selection', '工具选择准确率'],
            ['strict pass@1 (task)', '首轮通过率'],
            ['judge score', '裁判得分'],
          ])
          el(metric, 'span', labels.get(check.metric) || check.metric).title = check.note || ''
          const format = (v) => {
            if (v === null) return '—'
            if (check.unit === 'count') return String(v)
            if (check.unit === 'usd') return '$' + v.toFixed(6)
            if (check.unit === 'ms') return v.toFixed(1) + ' ms'
            if (check.unit === 'p') return v.toFixed(4)
            return (v * 100).toFixed(1) + '%'
          }
          el(metric, 'b', format(check.baseline) + ' → ' + format(check.candidate))
          if (check.baseline === null && check.passed) small(metric, '无基准')
          else el(metric, 'strong', check.passed ? '通过' : '未通过', check.passed ? 'ev-green' : 'ev-red')
        }
      } else el(output, 'pre', result.text)
      if (result.file) el(output, 'div', result.file, 'ev-path')
    }
    const grid = el(content, 'div', '', 'ev-fields')
    function field(label, wide = false) {
      const wrap = el(grid, 'label', '', wide ? 'ev-wide' : '')
      small(wrap, label)
      return wrap
    }
    function choice(key, label, items, index = 0, wide = false) {
      const options = items.length ? items : [['', '暂无可选文件']]
      if (!options.some(([id]) => id === form[key])) form[key] = (options[index] || options[0])[0]
      const list = select(field(label, wide), options, form[key], (v) => {
        form[key] = v
      })
      list.ariaLabel = label
      return list
    }
    function input(key, label, def = '', type = 'text') {
      const node = el(field(label), 'input')
      node.type = type
      node.ariaLabel = label
      node.value = form[key] ??= def
      node.oninput = () => {
        form[key] = node.value
      }
      return node
    }
    const numeric = (key, title, value) => input(key, title, value, 'number')
    function check(key, title, checked = false) {
      const wrap = el(grid, 'label', '', 'ev-tick')
      const node = el(wrap, 'input')
      node.type = 'checkbox'
      node.checked = form[key] ??= checked
      node.ariaLabel = title
      node.onchange = () => {
        form[key] = node.checked
      }
      el(wrap, 'span', title)
    }
    const hint = (text) => el(grid, 'div', text, 'ev-wide ev-callout')
    const profile = () => {
      const names = data.names.length ? data.names : ['main']
      const list = choice(
        'existing',
        '目标档案',
        [...names.map((n) => [n, n]), ['', '新建档案…']],
        Math.max(0, names.indexOf(data.name)),
      )
      const name = input('name', '档案名', form.existing)
      list.onchange = () => {
        form.existing = list.value
        name.value = form.name = list.value
        name.disabled = !!list.value
      }
      name.disabled = !!form.existing
    }
    const bench = () => {
      choice('benchmark', 'Benchmark', lib.benchmarks, 0, true)
      if (!lib.benchmarks.length) {
        hint('请先在测试集里导出 Benchmark，或将已有文档放入本地 benchmarks 目录。')
        btn(grid, '前往测试集', () => {
          page = '测试集'
          task(catalog)
        })
      }
    }
    const single = () => choice('run', '评测报告', lib.runs, 0, true)
    const pair = () => {
      choice('base', '基准报告', lib.runs)
      choice('run', '候选报告', lib.runs, 1)
    }
    const trials = () => numeric('trials', '每例执行次数', 1)
    const seed = () => numeric('seed', '随机种子', 42)
    if (kind === 'ab') {
      bench()
      choice('a', 'A · 基线配置', lib.patches)
      choice('b', 'B · 候选配置', lib.patches, 1)
      profile()
      trials()
      numeric('daily', '每日执行上限', 80)
      choice('confirmTrials', '退化或波动时追加复测', [
        ['0', '关闭'],
        ['2', '追加 2 轮'],
        ['5', '追加 5 轮'],
        ['10', '追加 10 轮'],
      ])
      seed()
      check('affected', '只测受影响的用例')
      check('diagnose', '复测并定位退化原因')
      check('gate', '出现退化时标为未通过')
      hint('先预览选择范围与用量。确认后将登记或更新目标档案的复测配置。')
    } else if (kind === 'archive') {
      profile()
      choice('archive', '历史 A/B 实验目录', lib.archives, 0, true)
      const upload = el(field('也可以选择本机 comparison.json', true), 'input')
      upload.type = 'file'
      upload.accept = '.json'
      upload.ariaLabel = '选择历史对照文件'
      upload.onchange = () => {
        studio.file = upload.files[0]
      }
      studio.file = null
      hint('只读收录对照结果，选中的文件将发送给当前 DSH 主机。文件优先于目录，不执行原配置。')
    } else if (kind === 'tick') {
      choice(
        'name',
        '已登记档案',
        data.names.map((n) => [n, n]),
        0,
        true,
      )
      hint('持续检测由 DSH 宿主运行。仅在策略开启、已到期且满足变化条件时执行。')
    } else if (kind === 'gate' || kind === 'regressionGate') {
      pair()
      if (kind === 'gate') {
        numeric('maxDrop', '质量下降上限 (%)', 0)
        for (const [key, title] of [
          ['maxCostIncrease', '成本增幅'],
          ['maxLatencyIncrease', '耗时增幅'],
          ['maxHallucinationIncrease', '幻觉率增幅'],
          ['maxSegmentDrop', '分组质量下降'],
        ])
          numeric(key, title + '上限 (%)', '').placeholder = '不限'
        check('significant', '仅拦截显著下降')
        check('allowIncomplete', '允许额外未评分项')
        hint('留空的预算不参与检查。结果保存为 JSON，供本地查阅和 CI 读取。')
      } else hint('用于同一测试集的两份行为回归报告。任一用例退化则不通过，执行错误单独标记。')
    } else if (kind === 'import') {
      choice('format', '日志格式', [
        ['codex', 'Codex'],
        ['claude-code', 'Claude Code'],
      ])
      choice('log', '会话日志', lib.logs)
    } else if (kind === 'fixture' || kind === 'api') {
      choice('suite', '测试集', lib.suites)
      trials()
      if (kind === 'fixture') choice('fixture', '模拟响应 JSON', lib.fixtures, 0, true)
      else {
        input('model', '模型标识')
        if (!lib.api) hint('当前宿主未配置 REGRESSION_API_URL。可在测试集里直接使用当前 DSH 模型。')
      }
    } else if (kind === 'dashboard' || kind === 'leaderboard') {
      form.runs ??= lib.runs.slice(0, 2).map(([id]) => id)
      check('strict', '按严格首轮通过率排序')
      hint('按勾选顺序输出。两份报告生成对比看板，三份以上生成排行榜。')
      for (const [id, label] of lib.runs) {
        const wrap = el(grid, 'label', '', 'ev-tick ev-wide')
        const box = el(wrap, 'input')
        box.type = 'checkbox'
        box.checked = form.runs.includes(id)
        box.onchange = () => {
          form.runs = form.runs.filter((v) => v !== id)
          if (box.checked) form.runs.push(id)
        }
        el(wrap, 'span', label)
      }
    } else {
      if (['run', 'validate', 'provenance', 'reproduce'].includes(kind)) bench()
      if (['report', 'provenance', 'export', 'reproduce', 'rejudge'].includes(kind)) single()
      if (['compare', 'segments'].includes(kind)) pair()
      if (kind === 'run') {
        trials()
        seed()
        numeric('concurrency', '并发数', 1)
      }
      if (kind === 'rejudge') {
        input('judge', '裁判模型 · 提供方/模型').placeholder = '沿用原裁判'
        numeric('maxScore', '指定裁判时的满分', 10)
        input('rubric', '指定裁判时的评分要求')
        check('onlyMissing', '只补缺失评分')
      }
      if (kind === 'report') check('brief', '简要报告')
    }
    if (['report', 'compare', 'segments', 'validate', 'provenance', 'leaderboard'].includes(kind))
      check('json', '输出 JSON')
    const help = el(content, 'details', '', 'ev-fold')
    el(help, 'summary', '本地文件放在哪里？')
    el(help, 'pre', lib.home, 'ev-code')
    small(
      help,
      '将可信文件放入对应子目录后点右上角刷新。benchmarks 放评测文档，patches 放可信补丁，runs 放报告，archives 放完整实验子目录，logs 放 JSONL，fixtures 放模拟响应。输出在 exports、runs 和 experiments。',
    )
    small(foot, hasCost ? '先预览，确认后才会执行' : '本地处理 · 不调用模型')
    btn(
      foot,
      titles[kind] || (hasCost ? '预览用量' : '开始处理'),
      () =>
        task(async () => {
          const payload = { ...form }
          if (kind === 'archive' && studio.file) {
            if (studio.file.size > 1000000) throw Error('文件超过 1 MB，请使用本地实验目录。')
            payload.comparison = await studio.file.text()
          }
          if (['archive', 'ab'].includes(kind) && !payload.name) throw Error('请填写新档案名')
          await run(payload)
        }),
      'primary',
    )
  }

  const insightPages = initial.insights ? ['评测总览', '可信度', '被动评测'] : []
  let range = '7',
    scope = '',
    example = null
  function insightView(main) {
    const info = data.insights,
      passive = page === '被动评测',
      home = page === '评测总览'
    const head = el(main, 'div', '', 'ev-head ev-flex')
    el(head, 'h2', page)
    if (home) btn(head, 'Agent 评测', openAgents, 'ag-entry')
    const refresh = () => load(data.name ? 'show ' + data.name : 'show')
    if (info.spans && page !== '可信度')
      select(
        head,
        ['7', '30', '90'].map((n) => [n, '近 ' + n + ' 天']),
        range,
        (v) => {
          range = v
          render()
        },
      ).ariaLabel = '统计周期'
    const reload = btn(head, '', refresh, 'ev-iconbutton')
    reload.ariaLabel = reload.title = '刷新总览'
    icon(reload, 'refresh')
    const area = el(main, 'div', '', 'ev-scroll ev-insight')
    const foot = row(main, 'ev-footer')
    const go = (title) => {
      page = title
      work.output = ''
      work.notice = ''
      render()
    }
    const jump = (p, t, title, cls) => btn(p, t, () => go(title), cls)
    const card = (p, title) => {
      const c = el(p, 'div', '', 'ei-card')
      el(c, 'h3', title)
      return c
    }
    const metrics = (p, entries) => {
      const wrap = el(p, 'div', '', 'ei-numbers')
      for (const [label, v] of entries) {
        const part = el(wrap, 'div')
        small(part, label)
        el(part, 'strong', String(v))
      }
    }
    const alert = (msg, bad = false) => el(area, 'div', msg, 'ev-banner ' + (bad ? 'ev-red' : 'ev-green'))
    if (work.notice) alert(work.notice, true).role = 'alert'
    if (work.output) alert(work.output)
    if (info.problem) alert(info.problem, true)
    if (!info.spans) return
    const d = info.spans[range]
    const review = (p) =>
      btn(
        p,
        '审核候选',
        () =>
          task(async () => {
            work.sources = await json('sources')
            work.mode = '历史会话'
            work.source = info.archive
            work.selected.clear()
            await catalog()
            await inbox(1)
            page = '纠正记录'
          }),
        'primary',
      )
    const collection = (p, label, action, cls) =>
      btn(
        p,
        label,
        () =>
          task(async () => {
            await execute('work observe ' + action)
            data = JSON.parse(await request(data.name ? 'show ' + data.name : 'show'))
            scope = ''
            work.sources = null
          }),
        cls,
      )
    const bars = (p, rows) => {
      const graph = el(p, 'div', '', 'ei-days')
      const max = Math.max(1, ...rows.map((v) => v.turns))
      for (const r of rows) {
        const bar = el(graph, 'div')
        bar.style.height = (100 * r.turns) / max + '%'
        bar.title = r.day + ' · ' + r.turns + ' 轮 · ' + r.signals + ' 轮信号'
        el(bar, 'i').style.height = (r.turns ? (100 * r.signals) / r.turns : 0) + '%'
      }
      const axis = row(p)
      small(axis, rows[0].day.slice(5))
      small(axis, '对话轮次 · 深色为信号')
      small(axis, rows.at(-1).day.slice(5))
    }
    if (passive) {
      const intro = card(
        area,
        info.enabled ? '正在本机采集' : info.archive ? '采集已暂停' : '从日常对话积累用例',
      )
      el(
        intro,
        'p',
        '开启后立即扫描所选目录，DSH 运行时每 5 分钟检查更新。将脱敏后的任务、纠正摘要与工具名称保存在本机。暂停会保留已采集的内容。',
      )
      const controls = row(intro, 'ei-ctrl')
      if (info.enabled) {
        small(controls, info.path === '.' ? '全部会话' : info.path)
        collection(controls, '立即扫描', 'refresh', 'primary')
        collection(controls, '暂停采集', 'pause')
      } else if (work.sources) {
        const list = work.sources.scopes
        scope = scope || list[0].name
        select(
          controls,
          list.map((s) => [s.name, s.path === '.' ? '全部会话' : s.path]),
          scope,
          (v) => {
            scope = v
          },
        ).ariaLabel = '采集范围'
        btn(
          controls,
          '开启本机采集',
          () =>
            task(async () => {
              await execute('work observe enable ' + scope)
              data = JSON.parse(await request(data.name ? 'show ' + data.name : 'show'))
              scope = ''
              work.sources = null
            }),
          'primary',
        )
      } else
        btn(
          controls,
          '选择会话目录',
          () =>
            task(async () => {
              work.sources = await json('sources')
            }),
          'primary',
        )
      if (info.archive)
        small(
          intro,
          date(info.at) +
            ' · ' +
            info.logs +
            ' 份独立日志 · 跳过 ' +
            info.skipped +
            ' 份 · 已通过 ' +
            info.counts.approved +
            ' · 已拒绝 ' +
            info.counts.rejected,
        )
      if (d.alert) alert('信号占比较前一期上升 ' + d.delta + ' 个百分点，建议复核。', true)
      metrics(area, [
        ['对话轮次', d.turns],
        ['出现信号', d.signals],
        ['正常结束', d.completed],
        ['报错后调用成功', d.recovered],
      ])
      const sides = el(area, 'div', '', 'ei-grid')
      const chart = card(sides, '会话活动')
      bars(chart, d.timeline)
      small(chart, '按 UTC 日统计。同一轮多项信号只计一次，正常结束不代表任务成功。')
      const signals = card(sides, '信号分布')
      const grid = el(signals, 'div', '', 'ei-tags')
      for (const [key, name] of Object.entries(info.labels)) {
        const item = row(grid)
        small(item, name)
        el(item, 'b', String(d[key] || 0))
      }
      small(foot, '本机处理 · 不调用模型 · 累计待审核 ' + info.counts.pending + ' 条')
      if (info.archive) review(foot)
      return
    }
    const current = data.records?.find((r) => r.id === data.current)
    const demoMode = example && !current
    const item = current || example
    const quality = current ? data.detail?.reliability : example?.quality
    const experiment = (p) => btn(p, '新建 A/B 实验', () => openStudio('A/B 实验'), 'primary')
    if (demoMode) {
      const note = row(area, 'ei-sample')
      el(note, 'b', '离线示例 · 内置模拟响应，不计入个人档案')
      btn(note, '退出示例', () => {
        example = null
        render()
      })
    }
    if (home) shortcuts(area)
    const study = home && !demoMode && info.research
    if (study) {
      const winner = study.rows.find((r) => r.id === study.winner)
      const lead = el(area, 'div', '', 'ex-lead')
      const text = el(lead, 'div')
      small(text, '最近一次配置实验  /  ' + date(study.at))
      el(text, 'h3', winner ? '推荐 · ' + winner.name : '暂没有可验证的配置建议')
      small(text, study.rows.length + ' 套配置 · ' + study.runs + ' 次执行 · ' + study.title)
      btn(lead, '查看对照报告', () => openLab('opt', study.id), 'primary')
      const r = winner || study.rows[0]
      metrics(area, [
        ['任务通过率', pct(r.rate)],
        ['平均耗时', ms(r.ms)],
        ['单次成功成本', money(r.cost)],
        ['平均工具调用', r.calls],
      ])
    }
    if (!item && !study) {
      const intro = el(area, 'div', '', 'ei-intro')
      const infoBlock = el(intro, 'div')
      small(infoBlock, 'DSH EVAL   /   个人评测')
      el(infoBlock, 'h2', '记录你的第一次评测')
      el(infoBlock, 'p', '用同一组任务比较两套配置，看看哪些能力改善了，哪些需要再验证。')
      const actions = row(infoBlock, 'ei-ctrl')
      experiment(actions)
      btn(actions, '体验离线示例', () =>
        task(async () => {
          example = await json('sample')
        }),
      )
      const art = el(intro, 'div', '', 'ei-art')
      art.innerHTML =
        '<svg viewBox="0 0 190 170" aria-hidden="true"><g stroke="currentColor" fill="none"><path d="M95 6 166 47V126L95 166 24 126V47Z M95 30 146 59V114L95 142 44 114V59Z M95 54 126 71V102L95 118 64 102V71Z M95 6V166 M24 47 166 126 M166 47 24 126" opacity=".28"/><path d="M95 24 137 63 163 124 95 135 42 116 61 69Z" stroke-width="2" fill="currentColor" fill-opacity=".13"/><path d="M95 47 161 50 133 108 95 154 57 108 31 51Z" stroke="#12a998" stroke-width="2" fill="#12a998" fill-opacity=".12"/></g></svg>'
      if (data.message) alert(data.message, true)
      const tiles = el(area, 'div', '', 'ei-grid')
      const a = card(tiles, '从日常使用中发现问题')
      el(a, 'p', '记录重复请求、人工接管和工具报错，逐条决定哪些值得复测。')
      jump(a, info.archive ? '查看 ' + info.counts.pending + ' 条待审候选' : '设置被动评测', '被动评测')
      const b = card(tiles, '已有测试集或历史结果？')
      el(b, 'p', '检查规则是否冲突，或导入本机 A/B 报告，直接查看诊断和趋势。')
      const nav = row(b, 'ei-ctrl')
      btn(nav, '检查测试集', () => {
        page = '测试集'
        task(catalog)
      })
      btn(nav, '导入报告', () => openStudio('A/B 实验', 'archive'))
    }
    if (item && home) {
      const latest = data.records?.at(-1)
      const points = (data.records || []).filter(
        (r) =>
          r.group === item.group &&
          !r.errors &&
          !r.probeError &&
          r.at >= Math.floor(info.now / 86400000) * 86400000 - (range - 1) * 86400000 &&
          r.at <= info.now,
      )
      if (current) {
        const stamp = row(area)
        small(
          stamp,
          (current === latest ? '最新对照' : '历史对照') + ' · ' + date(item.at) + ' · ' + item.model,
        )
        if (current !== latest) btn(stamp, '回到最新', refresh)
      }
      const scores = el(area, 'div', '', 'ex-dash')
      for (const [title, v, sub] of [
        ['基线 A', pct(item.a), '任务通过率'],
        ['候选 B', pct(item.b), '任务通过率'],
        ['改善用例', item.improved, '对照基线'],
        ['退化用例', item.regressed, quality?.verdict || '待核对'],
      ]) {
        const part = el(scores, 'div')
        small(part, title)
        el(part, 'strong', String(v))
        small(part, sub)
      }
      const cards = el(area, 'div', '', 'ei-grid')
      const cap = card(cards, '能力分布')
      const skills = item.skills.filter((k) => k.b !== null)
      const list = skills.slice(0, 8)
      if (list.length >= 3) {
        const layout = el(cap, 'div', '', 'ei-radar')
        const svg = el(layout, 'div')
        const xy = (i, value) => {
          const theta = (i * 2 * Math.PI) / list.length
          return [90 + value * 0.72 * Math.sin(theta), 90 - value * 0.72 * Math.cos(theta)]
        }
        const polygon = (field, color) =>
          '<polygon points="' +
          list
            .map((v, i) => xy(i, typeof field === 'string' ? Number(v[field]) : field).join(','))
            .join(' ') +
          '" fill="' +
          color +
          '" fill-opacity=".10" stroke="' +
          color +
          '" stroke-width="2"/>'
        svg.innerHTML =
          '<svg viewBox="0 0 180 180" aria-hidden="true">' +
          [100, 75, 50, 25].map((n) => polygon(n, 'var(--line)')).join('') +
          polygon('a', '#0ca995') +
          polygon('b', '#4377ff') +
          list
            .map(
              (_, i) =>
                '<text x="' +
                xy(i, 116)[0] +
                '" y="' +
                (xy(i, 116)[1] + 4) +
                '" text-anchor="middle" fill="var(--muted)" font-size="12">' +
                (i + 1) +
                '</text>',
            )
            .join('') +
          '</svg>'
        const legend = el(layout, 'div')
        list.forEach((s, i) => small(legend, i + 1 + ' · ' + s.name + '  ' + pct(s.b)))
      } else
        for (const s of list) {
          const metric = row(cap, 'ei-ctrl')
          small(metric, s.name)
          el(metric, 'b', pct(s.a) + ' → ' + pct(s.b))
          el(el(cap, 'div', '', 'ev-meter'), 'div').style.width = s.b + '%'
        }
      small(
        cap,
        list.length ? '基线 A → 候选 B   /   展示 ' + list.length + ' 项有效能力' : '暂无有效能力数据',
      )
      const trend = card(cards, '同组趋势')
      if (points.length >= 2) {
        const plot = el(trend, 'div', '', 'ei-line')
        const line = (key, color) =>
          '<polyline points="' +
          points.map((r, i) => 8 + (284 * i) / (points.length - 1) + ',' + (108 - Number(r[key]))).join(' ') +
          '" fill="none" stroke="' +
          color +
          '" stroke-width="2.5" stroke-linejoin="round"/>'
        plot.innerHTML =
          '<svg viewBox="0 0 300 116"><path d="M8 8H292M8 58H292M8 108H292" stroke="var(--line)" stroke-dasharray="4 4"/>' +
          line('a', '#0ca995') +
          line('b', '#4377ff') +
          '</svg>'
        small(trend, points.length + ' 次有效对照 · B ' + pct(points[0].b) + ' → ' + pct(points.at(-1).b))
      } else
        el(trend, 'p', demoMode ? '示例仅运行一次，不写入历史。' : '所选时间内至少需要两次同组有效对照。')
      if (current) jump(trend, '查看历史趋势', '历史趋势')
      const notes = card(area, '需要关注')
      const warning =
        item.errors || item.probeError
          ? '有执行异常，请检查诊断。'
          : item.regressed
            ? '本次有 ' + item.regressed + ' 条用例退化，建议核对复测证据。'
            : '本次未观察到退化。'
      const line = row(notes)
      el(line, 'span', warning + ' ' + (quality?.verdict || ''))
      jump(line, '查看可信度', '可信度')
      if (current) {
        const activity = row(notes)
        small(
          activity,
          info.archive
            ? (d.alert ? '信号占比上升 · ' : '') +
                d.signals +
                ' 轮信号 · 累计待审 ' +
                info.counts.pending +
                ' 条'
            : '开启被动评测，从日常会话中积累测试。',
        )
        jump(activity, '查看会话', '被动评测')
      }
    }
    if (item && !home) {
      if (!quality) alert(data.detail.problem, true)
      else {
        const interval = (x) => (x ? x.join('% – ') + '%' : '暂无')
        const lead = card(area, quality.verdict)
        el(
          lead,
          'p',
          '候选 B 通过 ' +
            quality.right +
            ' / ' +
            quality.n +
            ' 个有效配对，95% Wilson 区间 ' +
            interval(quality.interval) +
            '。',
        )
        small(lead, '按配对轮次估算，重复任务可能相关。区间只描述 B 的通过率，不代表 A/B 差异显著。')
        metrics(area, [
          ['结果波动', quality.unstable],
          ['不足 3 轮', quality.uncertain],
          ['追加复测', quality.reviewed],
          ['复测仍退化', quality.repeated],
        ])
        const table = card(area, '逐例证据')
        small(table, '主测 A → B · 排除异常配对。追加复测独立列示，不参与主测排名。')
        for (const v of quality.items) {
          const line = row(table, 'ei-case')
          const meta = el(line, 'div')
          el(meta, 'b', v.id)
          small(
            meta,
            '主测 ' +
              v.left +
              '/' +
              v.n +
              ' → ' +
              v.right +
              '/' +
              v.n +
              ' · 异常 ' +
              v.errors +
              ' · B 区间 ' +
              interval(v.interval),
          )
          if (v.extra)
            small(
              meta,
              '复测 ' +
                v.extra.left +
                '/' +
                v.extra.n +
                ' → ' +
                v.extra.right +
                '/' +
                v.extra.n +
                ' · 异常 ' +
                v.extra.errors,
            )
          el(line, 'strong', v.state, 'ei-pill')
        }
        small(
          area,
          '在 A/B 实验中可开启退化或波动时追加复测。当前档案' +
            (data.confirmTrials ? '追加 ' + data.confirmTrials + ' 轮。' : '未开启。'),
        )
      }
    }
    if (home && !item && study) {
      const daily = row(area, 'ei-card')
      small(daily, info.archive ? '待审核 ' + info.counts.pending + ' 条' : '从日常会话持续积累测试用例')
      jump(daily, '设置被动评测', '被动评测')
    }
    if (home && !demoMode) {
      const weekly = el(area, 'details', '', 'ev-fold')
      el(weekly, 'summary', '评测周报 · 最近 7 天')
      for (const line of info.summary) el(weekly, 'p', line)
      btn(weekly, '保存周报', () =>
        task(async () => {
          work.output = '已保存到 ' + (await execute(('work weekly ' + (data.name || '')).trim()))
        }),
      )
    }
    small(
      foot,
      demoMode
        ? '内置样例 · 零模型用量'
        : current
          ? '主测与追加复测分开统计'
          : '本机档案 · 仅在确认实测后调用模型',
    )
    if (current) jump(foot, '打开诊断与复测', '诊断结果', 'primary')
    else if (demoMode) jump(foot, home ? '查看逐例证据' : '返回总览', home ? '可信度' : '评测总览', 'primary')
  }
  const agentCall = (op, fields = {}) => sendStudio({ ...fields, kind: 'agent', op })
  let ag = {}
  function openAgents() {
    page = 'Agent 评测'
    ag = { filter: 'all', index: 0 }
    task(async () => {
      const lib = await agentCall('catalog')
      ag.lib = lib
      ag.form = { trials: 1, benchmark: '', agents: [lib.defaultId], ids: lib.tasks.map((t) => t.id) }
      if (lib.recent.length) ag.result = await agentCall('report', { id: lib.recent[0] })
    })
  }
  function agentPanel(main) {
    const { lib, form: f, result: r, plan } = ag
    const head = el(main, 'div', '', 'ev-head ev-flex')
    el(head, 'h2', page)
    const area = el(main, 'div', '', 'ev-scroll ev-lab ex-body')
    const foot = row(main, 'ev-footer')
    const action = (p, title, fn, cls) => btn(p, title, () => task(fn), cls)
    const refresh = btn(head, '', openAgents, 'ev-iconbutton')
    refresh.ariaLabel = '刷新 Agent 评测'
    icon(refresh, 'refresh')
    if (work.notice) el(area, 'div', work.notice, 'ev-banner ev-red').role = 'alert'
    if (!lib) return
    const setResult = (result) => {
      Object.assign(ag, { result, detail: false, filter: 'all', index: 0, plan: null })
    }
    if (lib.recent.length && !plan) {
      select(
        head,
        [['', '选择历史评测'], ...lib.recent.map((id) => [id, date(Number(id.split('-')[0]))])],
        r?.id || '',
        (id) => task(async () => setResult(id ? await agentCall('report', { id }) : null)),
      ).ariaLabel = 'Agent 评测记录'
    }
    const wrap = el(area, 'div', '', 'ag-space')
    const top = (title, parent = wrap) => {
      const b = el(parent, 'div', '', 'ag-top')
      el(b, 'h3', title)
      return b
    }
    const hint = (t) => el(wrap, 'p', t, 'ag-hint')
    const inspect = (p, t, preview) => {
      el(p, 'p', t.prompt)
      small(p, '验收条件')
      for (const text of t.checks) el(p, 'div', text)
      if (preview) el(p, 'pre', JSON.stringify(t.files, null, 2), 'ev-code')
    }
    const preview = async (spec) => {
      const plan = await agentCall('plan', spec)
      ag.spec = spec
      ag.plan = plan
    }
    if (plan) {
      small(top('确认评测范围'), plan.title)
      hint(
        plan.agents.join('、') +
          '　共 ' +
          plan.tasks.length +
          ' 项任务，每项 ' +
          plan.trials +
          ' 轮，合计 ' +
          plan.runs +
          ' 次执行。',
      )
      small(
        wrap,
        '任务和初始文件会提供给模型。各轮使用独立工作区，真实工具仍可能联网。每次执行可能产生多次模型请求和费用。',
      )
      const list = el(wrap, 'div', '', 'ag-list')
      for (const t of plan.tasks) {
        const d = el(list, 'details', '', 'ev-fold')
        el(d, 'summary', t.name + '　' + t.ability)
        inspect(d, t, true)
      }
      btn(foot, '返回修改', () => {
        ag.plan = null
        render()
      })
      action(
        foot,
        '确认执行 ' + plan.runs + ' 次',
        async () => {
          ag.plan = null
          const result = await agentCall('run', { ...ag.spec, token: plan.token })
          lib.recent.unshift(result.id)
          setResult(result)
        },
        'primary',
      )
      return
    }
    if (!r) {
      action(
        top('选择 Agent 配置'),
        '查看示例报告',
        async () => setResult(await agentCall('sample')),
        'ag-link',
      )
      const toggle = (parent, k, id, name, description) => {
        const on = f[k].includes(id)
        const b = btn(
          parent,
          '',
          () => {
            f[k] = on ? f[k].filter((x) => x !== id) : [...f[k], id]
            render()
          },
          on ? 'ag-on' : '',
        )
        b.ariaPressed = on
        b.ariaLabel = name
        el(b, 'i', on ? '✓' : '')
        const label = el(b, 'span')
        el(label, 'b', name)
        small(label, description)
      }
      const grid = el(wrap, 'div', '', 'ag-checks')
      lib.patches.forEach(([id, name], i) =>
        toggle(
          grid,
          'agents',
          id,
          name,
          ['DSH 无额外补丁', '检查项目规则的作用', '检查技能工具的作用', '检查写入工具的作用'][i] ||
            '本地评测配置',
        ),
      )
      const form = el(wrap, 'div', '', 'ev-fields')
      const choose = (title, k, list) => {
        const h = el(form, 'label')
        small(h, title)
        select(h, list, String(f[k]), (v) => {
          f[k] = k === 'trials' ? Number(v) : v
          render()
        }).ariaLabel = title
      }
      choose('任务集', 'benchmark', [['', '内置综合评测'], ...lib.benchmarks])
      choose(
        '每项执行轮数',
        'trials',
        [1, 2, 3, 5].map((n) => [String(n), n + ' 轮']),
      )
      if (!f.benchmark) {
        const all = f.ids.length === lib.tasks.length
        btn(
          top('评测任务'),
          all ? '取消全选' : '全选任务',
          () => {
            f.ids = all ? [] : lib.tasks.map((t) => t.id)
            render()
          },
          'ag-link',
        )
        const g = el(wrap, 'div', '', 'ag-checks')
        for (const t of lib.tasks) toggle(g, 'ids', t.id, t.name, t.ability)
      }
      small(wrap, '每轮在独立的 DSH 环境运行。可选 1 至 4 个配置，不会继承当前对话的全部插件或记忆。')
      small(
        foot,
        f.agents.length +
          ' 个配置' +
          (f.benchmark
            ? ' · 预览时核算执行次数'
            : ' · 预计执行 ' + f.agents.length * f.trials * f.ids.length + ' 次'),
      )
      const b = action(foot, '预览 Agent 评测', () => preview(f), 'primary')
      b.disabled = !f.agents.length || f.agents.length > 4 || (!f.benchmark && !f.ids.length)
      return
    }
    const change = (values) => {
      Object.assign(ag, values)
      render()
    }
    const header = top(r.title)
    small(header, r.sample ? '示例数据 · 不计入历史' : date(r.at))
    const subtitle = r.tasks.length + ' 项任务 × ' + r.rows.length + ' 个配置 × ' + r.trials + ' 轮'
    if (!ag.detail) {
      const table = el(wrap, 'div', '', 'ag-sheet ag-scroll')
      const rank = (values, index) => {
        const line = el(table, 'div', '', 'ag-rank')
        values.forEach((value, k) => {
          const s = el(line, 'span')
          if (!k && index !== undefined) el(s, 'i', '', 'ag-dot ag-c' + index)
          el(s, 'span', String(value))
        })
      }
      rank(['Agent 配置', '任务通过率', '通过 / 有效', '平均耗时', '工具 / 轮', '异常'])
      for (const [i, a] of r.rows.entries())
        rank([a.name, pct(a.rate), a.wins + ' / ' + a.completed, ms(a.ms), a.calls ?? '—', a.errors], i)
      const cap = top('能力分布')
      const legend = el(cap, 'div', '', 'ag-legend')
      for (const [i, a] of r.rows.entries()) {
        const item = el(legend, 'span')
        el(item, 'i', '', 'ag-dot ag-c' + i)
        el(item, 'span', a.name)
      }
      const grid = el(wrap, 'div', '', 'ag-sheet ag-grid')
      for (const [j, t] of r.rows[0].abilities.entries()) {
        const line = el(grid, 'div', '', 'ag-ability')
        el(line, 'span', t.name)
        const lanes = el(line, 'div')
        for (const [i, a] of r.rows.entries()) {
          const item = a.abilities[j]
          const lane = el(lanes, 'div', '', 'ag-lane')
          const track = el(lane, 'div', '', 'ag-track')
          el(track, 'i', '', 'ag-dot ag-c' + i).style.width = (item.rate ?? 0) + '%'
          el(lane, 'span', item.n ? item.passed + '/' + item.n : '—')
          lane.title = a.name + ' · ' + pct(item.rate)
        }
      }
      const errors = r.rows.reduce((n, a) => n + a.errors, 0)
      const failed = r.rows.reduce((n, a) => n + a.failed, 0)
      hint(
        subtitle +
          '。' +
          (errors
            ? '有 ' + errors + ' 次执行异常，未计入通过率，请先排查运行环境。'
            : failed
              ? '有 ' + failed + ' 次未通过，打开任务明细可核对回答、工具与文件变化。'
              : '所有轮次通过。结果仅覆盖本次任务。') +
          (r.trials < 3 ? ' 建议至少执行 3 轮检查波动。' : ''),
      )
      btn(foot, '任务明细', () => change({ detail: true }), 'primary')
    } else {
      const tools = el(wrap, 'div', '', 'ag-top')
      select(
        tools,
        r.rows.map((a, i) => [String(i), a.name]),
        String(ag.index),
        (v) => change({ index: Number(v) }),
      ).ariaLabel = '查看 Agent'
      select(
        tools,
        [
          ['all', '全部结果'],
          ['fail', '未通过'],
          ['error', '执行异常'],
          ['pass', '通过'],
        ],
        ag.filter,
        (v) => change({ filter: v }),
      ).ariaLabel = '筛选任务结果'
      const a = r.rows[ag.index]
      small(
        wrap,
        '模型路由 ' +
          (a.routes.join('、') || '未知') +
          '　平均 Token ' +
          (a.tokens ?? '—') +
          '　平均耗时 ' +
          ms(a.ms),
      )
      const list = el(wrap, 'div', '', 'ag-list')
      let n = 0
      for (const s of a.samples) {
        const status = s.pass === null ? 'error' : s.pass ? 'pass' : 'fail'
        if (ag.filter !== 'all' && ag.filter !== status) continue
        const t = r.tasks.find((t) => t.id === s.id)
        const d = el(list, 'details', '', 'ev-fold')
        d.open = n++ === 0
        el(
          d,
          'summary',
          { error: '异常', pass: '通过', fail: '未通过' }[status] +
            '　' +
            t.name +
            '　·　第 ' +
            s.trial +
            ' 轮　' +
            ms(s.ms),
          s.pass ? 'ev-green' : 'ev-red',
        )
        inspect(d, t, false)
        if (s.problem) el(d, 'p', s.problem, 'ev-red')
        el(d, 'pre', s.answer || '没有回答文本', 'ev-code')
        small(d, '工具 ' + (s.tools.join(' → ') || '无调用记录') + '　报错 ' + s.failures + ' 次')
        small(d, '文件变化 ' + (s.diff.join('、') || '无记录'))
      }
      if (!n) small(list, '没有符合筛选条件的任务')
      if (r.folder) el(wrap, 'pre', r.folder, 'ev-code')
      btn(foot, '返回能力概况', () => change({ detail: false }))
    }
    if (!r.sample) action(foot, '同条件复测', () => preview({ ...r.spec, replay: r.id }))
    btn(foot, '新建评测', () => {
      setResult(null)
      render()
    })
  }

  const labModes = [
    ['ask', '智能评测'],
    ['verify', '产物验证'],
    ['blind', '盲评校准'],
    ['inspect', '插件与 Skill'],
    ['replay', '历史重放'],
    ['opt', '配置优化'],
  ]
  const priorityNames = [
    ['quality', '能力优先'],
    ['fast', '速度优先'],
    ['cheap', '成本优先'],
    ['steady', '稳定优先'],
  ]
  const money = (n) => (n == null ? '—' : '$' + Number(n.toFixed(5)))
  const ms = (n) => (n == null ? '—' : n < 1000 ? n + ' ms' : Number((n / 1000).toFixed(2)) + ' s')
  const labCall = (op, params = {}) => sendStudio({ ...params, kind: 'lab', op })
  let lab = {}
  function openLab(mode = 'ask', study = '', blindStudy = '') {
    page = '评测实验室'
    const f = {
      goal: '',
      trials: '3',
      budget: '36',
      match: false,
      ids: [],
      source: mode === 'replay' ? 'node' : 'bench',
      priority: '',
      context: true,
      judges: '',
      human: '',
      rubric: '优先检查事实、任务完整性和指令遵循。',
      type: 'file',
      sourceText: '',
      expected: '',
      models: '',
      study: '',
    }
    lab = { mode, f }
    task(async () => {
      const lib = await labCall('catalog')
      lab.lib = lib
      f.base = lib.current || lib.patches[0][0]
      f.benchmark = lib.benchmarks[0]?.[0] || ''
      if (study) {
        lab.result = await labCall('study', { study })
        return
      }
      if (mode === 'opt' || mode === 'inspect') {
        f.goal = mode === 'opt' ? '比较几套配置，找出最稳定的方案' : '检查项目指令与 Skill 工具的组合影响'
        f.ids = lib.patches
          .slice(1, mode === 'opt' ? 4 : 3)
          .map((p) => p[0])
          .filter((id) => id !== f.base)
        f.combine = mode === 'inspect' && f.ids.length === 2 && f.base === lib.patches[0][0]
      }
      if (mode === 'blind') f.study = blindStudy || lib.recent[0] || ''
      if (mode === 'replay') await labNodes()
    })
  }
  async function labNodes() {
    lab.sources = await json('sources')
    lab.nodes = await labCall('nodes', { archive: lab.f.archive })
    lab.f.node = lab.nodes[0]?.[0] || ''
  }
  function shortcuts(area) {
    const quick = el(area, 'div', '', 'ex-quick')
    const keys = ['评测实验室', '测试集', 'CI 门禁', '持续检测', '历史趋势', 'A/B 实验']
    labModes.forEach(([k, title], i) => {
      const b = btn(quick, title, () => openLab(k))
      icon(b, keys[i], 18)
    })
  }
  function experimentPanel(main) {
    const { f, mode, lib, result, plan, vote, decision, review, verification } = lab
    const head = el(main, 'div', '', 'ev-head ev-flex')
    el(head, 'h2', page)
    if (lib?.recent.length) {
      select(
        head,
        [['', '实验记录'], ...lib.recent.map((id) => [id, date(Number(id.split('-')[0]))])],
        result?.id || '',
        (id) => openLab('opt', id),
      ).ariaLabel = '实验记录'
    }
    const reload = btn(head, '', () => openLab(mode), 'ev-iconbutton')
    reload.ariaLabel = '重置实验'
    icon(reload, 'refresh')
    const area = el(main, 'div', '', 'ev-scroll ev-lab ex-body')
    const tabs = el(area, 'div', '', 'ev-switch')
    for (const [k, label] of labModes) btn(tabs, label, () => openLab(k), mode === k ? 'active' : '')
    const foot = row(main, 'ev-footer')
    const box = (p, title, cls = '') => {
      const wrap = el(p, 'div', '', 'ei-card ' + cls)
      el(wrap, 'h3', title)
      return wrap
    }
    const note = (p, t) => el(p, 'p', t, 'ex-note')
    const action = (p, t, fn, cls = '') => btn(p, t, () => task(fn), cls)
    const mainAction = (text, hint, fn) => {
      small(foot, hint)
      return action(foot, text, fn, 'primary')
    }
    const fields = (p) => el(p, 'div', '', 'ev-fields')
    const field = (p, t, wide = false) => {
      const holder = el(p, 'label', '', wide ? 'ev-wide' : '')
      small(holder, t)
      return holder
    }
    const choose = (p, k, title, items, fn, wide = false) => {
      const opts = items.length ? items : [['', '暂无可用记录']]
      if (!opts.some(([id]) => id === f[k])) f[k] = opts[0][0]
      const s = select(field(p, title, wide), opts, f[k], (v) => {
        f[k] = v
        if (fn) fn()
      })
      s.ariaLabel = title
      return s
    }
    const input = (p, k, title, placeholder = '', type = 'text', wide = false) => {
      const item = el(field(p, title, wide), type === 'area' ? 'textarea' : 'input')
      if (type !== 'area') item.type = type
      item.value = f[k] || ''
      item.placeholder = placeholder
      item.ariaLabel = title
      item.oninput = () => {
        f[k] = item.value
      }
      return item
    }
    const toggle = (p, k, label) => {
      const holder = el(p, 'label', '', 'ev-tick')
      const check = el(holder, 'input')
      check.type = 'checkbox'
      check.checked = !!f[k]
      check.ariaLabel = label
      check.onchange = () => {
        f[k] = check.checked
      }
      el(holder, 'span', label)
    }
    if (work.notice) el(area, 'div', work.notice, 'ev-banner ev-red').role = 'alert'
    if (work.output) el(area, 'div', work.output, 'ev-banner ev-green')
    if (!lib) return
    if (result) {
      const winner = result.rows.find((r) => r.id === result.winner)
      const change = async (op, id) => {
        const out = await labCall(op, { study: result.id, id, revision: lib.revision })
        lab.lib = await labCall('catalog')
        work.output = '后续评测默认配置 · ' + out.applied
      }
      const lead = el(area, 'div', '', 'ex-lead')
      const title = el(lead, 'div')
      small(title, result.title + '   /   ' + result.runs + ' 次执行 · 每例 ' + result.trials + ' 轮')
      el(title, 'h2', winner ? '推荐 · ' + winner.name : '证据不足，暂不推荐')
      note(title, result.advice.join(' ') || '通过率含全部主测轮次。可展开下方证据核对每个配置的表现。')
      el(lead, 'strong', winner ? pct(winner.rate) : '—')
      const rank = el(area, 'div', '', 'ex-table')
      const line = (cols, cls = '') => {
        const item = el(rank, 'div', '', 'ex-rank ' + cls)
        for (const v of cols) el(item, 'span', String(v))
      }
      line(['配置', '通过率', '平均耗时', '成功成本', '平均 Token', '全通过任务'], 'ex-key')
      for (const r of result.rows)
        line(
          [r.name, pct(r.rate), ms(r.ms), money(r.cost), r.tokens ?? '—', r.allPass + '/' + r.tasks],
          r === winner ? 'ex-win' : '',
        )
      small(area, '成功成本 = 所有计价轮次的总费用 ÷ 成功次数。缺少完整价格或成功记录时显示 —。')
      const goals = el(area, 'div', '', 'ex-goals')
      for (const [id, label] of priorityNames) {
        const hit = result.rows.find((r) => r.id === result.picks[id])
        const cell = el(goals, 'div')
        small(cell, label)
        el(cell, 'b', hit?.name || '证据不足')
      }
      if (result.interaction !== null)
        el(
          area,
          'div',
          '组合效应 ' + result.interaction + ' 个百分点 · 双开关与各单项变化之和的差异',
          'ev-banner',
        )
      if (result.origin) {
        const original = box(area, '原始节点 #' + result.origin.seq)
        note(original, result.origin.answer || '原始回答不可用')
        small(
          original,
          '原工具：' +
            (result.origin.tools.join(' → ') || '无记录') +
            ' · 已恢复 ' +
            result.origin.files.length +
            ' 个初始文件',
        )
      }
      for (const [i, measure] of result.effects.entries()) {
        const r = result.rows[i + 1],
          q = result.qualities[i]
        const fold = el(area, 'details', '', 'ev-fold')
        el(
          fold,
          'summary',
          r.name + '　' + q.verdict + ' · 降级 ' + q.losses + ' 轮 / 改善 ' + q.gains + ' 轮',
        )
        note(
          fold,
          '通过率变化 ' +
            measure.rate +
            ' 个百分点 · 每轮上下文变化 ' +
            (measure.context ?? '—') +
            ' Token · 平均工具调用 ' +
            r.calls +
            ' 次',
        )
        note(
          fold,
          'Skill 触发 ' +
            r.used +
            '/' +
            r.n +
            ' 轮 · ' +
            (r.skills.join('、') || '没有触发记录') +
            ' · 工具报错后恢复 ' +
            r.recovered +
            '/' +
            r.failures +
            ' 轮',
        )
        small(
          fold,
          '工具触发轮数 ' +
            (r.tools.map((t) => t.join(' × ')).join('、') || '—') +
            ' · 路由 ' +
            (r.routes.join('、') || '未知'),
        )
        small(fold, '实际配置变化 ' + (q.changes.join('、') || '未取得快照差异'))
        for (const [j, c] of measure.cases.entries()) {
          const p = result.pairs[i * measure.cases.length + j]
          const verdict = (v) => (v === null ? '异常' : v ? '通过' : '失败')
          const child = el(fold, 'details', '', 'ev-fold')
          el(
            child,
            'summary',
            c.id + ' · 第 ' + c.trial + ' 轮　' + verdict(c.before) + ' → ' + verdict(c.after),
          )
          el(child, 'p', p.prompt)
          for (const [index, answer] of [p.a, p.b].entries()) {
            el(child, 'b', p.names[index])
            el(child, 'pre', answer || '未返回文本', 'ev-code')
            small(
              child,
              '工具：' +
                (p.tools[index].join(' → ') || '无') +
                ' · 文件：' +
                (p.diff[index].join('、') || '无变化'),
            )
          }
        }
      }
      const possible = result.rows.filter((r) => r.verified && r.wins && result.trials >= 2)
      if (possible.length) {
        const bar = row(area, 'ex-apply')
        f.apply = f.apply || winner?.id
        choose(
          bar,
          'apply',
          '仅用于后续 DSH Eval 实验',
          possible.map((r) => [r.id, r.name]),
        )
        action(bar, '应用配置', () => change('apply', f.apply))
        if (lib.current || lib.previous) action(bar, '回滚配置', () => change('rollback'))
      }
      btn(foot, '重新规划', () => openLab(mode))
      btn(foot, '对回答做盲评', () => openLab('blind', '', '' + result.id), 'primary')
      return
    }
    if (mode === 'verify') {
      const desc = box(area, '验证实际产物')
      note(
        desc,
        '复制文本产物到独立目录。网页和代码在临时浏览器的沙箱框架中执行，不改动源文件。只加载你信任的内容。',
      )
      const form = fields(desc)
      choose(
        form,
        'type',
        '验证方式',
        [
          ['file', '文件 · 全文一致'],
          ['web', '网页 · 点击与文本'],
          ['code', '代码 · JavaScript 单元测试'],
        ],
        () => {
          lab.verification = null
          f.sourceText = ''
          f.expected = ''
          render()
        },
      )
      const upload = el(field(form, '选择产物或直接粘贴内容'), 'input')
      upload.type = 'file'
      upload.ariaLabel = '选择产物'
      upload.onchange = () =>
        task(async () => {
          const file = upload.files[0]
          if (file.size > 250000) throw Error('请使用 250 KB 以内的文本文件')
          f.sourceText = await file.text()
          lab.verification = null
        })
      input(
        form,
        'sourceText',
        f.type === 'code' ? '待测函数表达式' : '产物内容',
        f.type === 'code' ? '(a,b) => a + b' : '粘贴文本或 HTML',
        'area',
        true,
      )
      if (f.type === 'web') input(form, 'selector', '点击目标 · CSS 选择器', '#submit')
      input(
        form,
        'expected',
        f.type === 'web' ? '点击后应显示' : f.type === 'code' ? '测试向量 · JSON 数组' : '预期文件内容',
        f.type === 'code' ? '[{"args":[1,2],"result":3}]' : '填写预期值',
        f.type === 'web' ? 'text' : 'area',
        f.type !== 'web',
      )
      if (verification) {
        const output = box(area, '通过 ' + verification.passed + ' / ' + verification.total + ' 项检查')
        note(
          output,
          verification.checks
            .map((pass, i) => '第 ' + (i + 1) + ' 项 ' + (pass ? '通过' : '失败'))
            .join('　'),
        )
        small(output, verification.image || verification.folder)
      }
      mainAction('开始验证', '本机执行 · 不调用模型', async () => {
        lab.verification = null
        lab.verification = await labCall('verify', {
          type: f.type,
          source: f.sourceText,
          selector: f.selector,
          expected: f.expected,
        })
      })
      return
    }
    if (mode === 'blind') {
      if (decision) {
        const done = box(area, decision.verdict, 'ex-hero')
        note(
          done,
          '左侧为 ' +
            decision.left +
            ' · A 为 ' +
            decision.sources[0] +
            ' · B 为 ' +
            decision.sources[1] +
            ' · 人工选择 ' +
            decision.human,
        )
        for (const r of decision.results) note(done, r.judge + '　' + r.votes.join(' / ') + '　' + r.vote)
        for (const [name, c] of decision.calibration) {
          const item = box(area, name + ' · 历史校准')
          note(item, '与人工一致 ' + c.same + '/' + c.valid + ' 次 · 顺序敏感或无效 ' + c.excluded + ' 次')
        }
        btn(foot, '继续盲评', () => openLab('blind'), 'primary')
        return
      }
      if (vote) {
        el(area, 'h3', vote.prompt)
        const pair = el(area, 'div', '', 'ei-grid ex-pair')
        for (const [side, t] of [
          ['左侧回答', vote.left],
          ['右侧回答', vote.right],
        ])
          el(box(pair, side), 'pre', t, 'ev-code')
        if (review) {
          const check = box(area, '核对盲评用量')
          note(
            check,
            review.count
              ? '将发送显示的任务、回答和评分标准到 ' +
                  review.judges.join('、') +
                  '，交换顺序，共 ' +
                  review.count +
                  ' 次模型请求。'
              : '仅记录本次人工偏好，不调用模型。',
          )
          btn(foot, '返回调整', () => {
            lab.review = null
            render()
          })
          action(
            foot,
            '提交并揭晓',
            async () => {
              lab.decision = await labCall('judge', { ...f, key: vote.key })
            },
            'primary',
          )
        } else {
          const form = fields(area)
          choose(form, 'human', '你的判断', [
            ['', '先独立判断'],
            ['左', '左侧更好'],
            ['右', '右侧更好'],
            ['平局', '平局'],
          ])
          input(form, 'judges', '裁判模型 · 最多三个，留空仅人工', '提供方/模型，提供方/模型')
          input(form, 'rubric', '评分标准', '', 'text', true)
          mainAction('预览盲评', '每位裁判交换左右各评一次', async () => {
            lab.review = await labCall('judgePlan', { ...f, key: vote.key })
          })
        }
        return
      }
      const choosePair = box(area, '先看回答，再看来源')
      note(
        choosePair,
        '选择同一测试集的两份行为报告，或直接打开一次配置实验。模型身份和对应顺序会在提交判断后揭晓。',
      )
      const form = fields(choosePair)
      const reset = () => {
        lab.questions = null
        render()
      }
      choose(
        form,
        'study',
        '回答来源',
        [['', '行为评测报告'], ...lib.recent.map((id) => [id, '实验 · ' + date(Number(id.split('-')[0]))])],
        reset,
        true,
      )
      if (!f.study) {
        choose(form, 'a', '第一份报告', lib.reports, reset)
        f.b = f.b || lib.reports[1]?.[0]
        choose(form, 'b', '第二份报告', lib.reports, reset)
      }
      if (lab.questions) {
        choose(
          form,
          'index',
          '用例与轮次',
          lab.questions.map((r, i) => [String(i), r.caseId + ' · 第 ' + r.trial + ' 轮 · 对照 ' + (i + 1)]),
          null,
          true,
        )
        mainAction('随机排列回答', '不发送模型请求', async () => {
          lab.vote = await labCall('blind', f)
        })
      } else
        mainAction('读取配对回答', '只显示已保存的脱敏回答，长文本可能截断', async () => {
          const records = await labCall('answers', f)
          if (!records.length) throw Error('没有完整的双侧回答')
          lab.questions = records
        })
      return
    }
    if (plan) {
      const intro = box(area, plan.title + ' · ' + plan.selected + ' / ' + plan.total + ' 个任务', 'ex-hero')
      note(intro, plan.arms.join('　 / 　'))
      small(
        intro,
        '每例 ' +
          plan.trials +
          ' 轮，最多执行 ' +
          plan.runs +
          ' 次，预算上限 ' +
          plan.budget +
          ' 次。每个候选都会重新运行基线。',
      )
      small(
        intro,
        '参考用时 ' +
          (plan.estimate ? plan.estimate + ' 秒' : '样本不足') +
          ' · 参考费用 ' +
          (plan.cost === null ? '暂无完整定价' : money(plan.cost)) +
          ' · 按最近一次同配置记录估算',
      )
      if (plan.origin)
        note(
          intro,
          '节点 #' +
            plan.origin.seq +
            ' · ' +
            (plan.origin.context ? '恢复最近三轮的脱敏摘要' : '未带入历史上下文') +
            ' · 初始文件 ' +
            plan.origin.files.length +
            ' 个。无法恢复历史进程、远程工具或未记录的文件。',
        )
      for (const t of plan.tasks) {
        const detail = el(area, 'details', '', 'ev-fold')
        el(detail, 'summary', t.id + '　' + t.prompt.slice(0, 48))
        el(
          detail,
          'pre',
          t.prompt + '\n' + JSON.stringify({ files: t.files, checks: t.checks }, null, 2),
          'ev-code',
        )
      }
      note(
        area,
        '仅运行可信配置。任务、初始文件和选中的上下文可被模型读取，真实工具可能访问网络。每轮独立工作区，非系统级隔离。',
      )
      btn(foot, '调整方案', () => {
        lab.plan = null
        render()
      })
      action(
        foot,
        '确认执行 ' + plan.runs + ' 次',
        async () => {
          lab.plan = null
          lab.result = await labCall('run', { ...f, token: plan.token })
          lab.lib = await labCall('catalog')
          data = JSON.parse(await request(data.name ? 'show ' + data.name : 'show'))
        },
        'primary',
      )
      return
    }
    const intro = box(
      area,
      mode === 'replay'
        ? '回到这次回答之前'
        : mode === 'opt'
          ? '找到更适合你的配置'
          : mode === 'inspect'
            ? '测量插件与 Skill 的实际贡献'
            : '你想验证什么？',
      'ex-hero',
    )
    if (mode === 'ask') {
      const ask = el(intro, 'div', '', 'ex-search')
      const goal = el(ask, 'input')
      goal.value = f.goal
      goal.ariaLabel = '评测目标'
      goal.placeholder = '例如，检查最近的插件有没有影响编程能力'
      goal.oninput = () => {
        f.goal = goal.value
        f.ids = []
        f.priority = ''
        f.match = true
      }
      const suggest = action(
        ask,
        '生成方案',
        async () => {
          const out = await labCall('suggest', { goal: f.goal })
          f.priority = out.priority
          f.ids = out.scene === 'model' ? [] : out.ids.filter((id) => id !== f.base)
          lab.showModels = out.scene === 'model'
          if (out.scene === 'replay') {
            f.source = 'node'
            await labNodes()
          }
          work.output =
            '已选择「' +
            out.title +
            '」，请核对候选开关。内置开关只验证对应工具，单个插件或 Skill 需选用相应配置。'
        },
        'primary',
      )
      const pills = row(intro, 'ex-pills')
      for (const text of ['检查插件对编程的影响', '小说创作 Skill 是否有用', '对比模型', '找最稳定的配置'])
        btn(pills, text, () => {
          goal.value = text
          goal.oninput()
          suggest.onclick()
        })
    } else
      note(
        intro,
        mode === 'replay'
          ? '选择当前对话中的任意用户消息，或历史库中已审核的节点。仅重放选定任务。'
          : mode === 'inspect'
            ? '固定任务与种子，对比开关前后的通过率、工具触发、Token 和耗时。两项独立开关可以追加组合实验。'
            : '按执行预算在不同能力中轮流取样。选择偏好后比较每个配置的质量、速度、成本和稳定性。',
      )
    const form = fields(area)
    const history = async () => {
      lab.sources = await json('sources')
      f.archive = lab.sources.archives[0] || ''
    }
    if (mode !== 'replay')
      choose(
        form,
        'source',
        '任务来源',
        [
          ['bench', '本地 Benchmark'],
          ['history', '历史库 · 已审核任务'],
          ['node', '指定对话节点'],
        ],
        () =>
          task(async () => {
            if (f.source === 'history') await history()
            if (f.source === 'node') {
              f.archive = ''
              await labNodes()
            }
          }),
      )
    if (f.source === 'bench') choose(form, 'benchmark', '评测文档', lib.benchmarks)
    else {
      const options = (lab.sources?.archives || []).map((k) => [k, k])
      if (f.source === 'node') options.unshift(['', '当前会话'])
      choose(form, 'archive', '会话范围', options, () => {
        if (f.source === 'node') task(labNodes)
      })
      if (f.source === 'node') {
        choose(form, 'node', '历史节点', lab.nodes || [], null, true)
        input(form, 'contains', '预期回答包含 · 留空沿用原规则', '没有可验证规则时必填')
        toggle(form, 'context', '带入前文摘要，最多三轮')
      }
    }
    choose(form, 'priority', '优化偏好', [['', '根据目标判断'], ...priorityNames])
    choose(form, 'base', '基线配置', lib.patches, () => {
      f.ids = f.ids.filter((k) => k !== f.base)
      render()
    })
    choose(
      form,
      'trials',
      '每例轮次',
      ['1', '2', '3', '5', '10'].map((t) => [t, t + ' 轮']),
    )
    input(form, 'budget', '本次执行上限', '', 'number')
    if (mode === 'ask') toggle(form, 'match', '只选与目标领域匹配的任务')
    const choices = el(area, 'div', '', 'ex-choice')
    el(choices, 'h3', '候选配置')
    const list = el(choices, 'div', '', 'ex-pills')
    for (const [key, title] of lib.patches.filter(([k]) => k !== f.base)) {
      const button = btn(
        list,
        title,
        () => {
          f.ids = f.ids.includes(key) ? f.ids.filter((i) => i !== key) : [...f.ids, key]
          render()
        },
        f.ids.includes(key) ? 'chosen' : '',
      )
      button.ariaPressed = String(f.ids.includes(key))
    }
    const extras = fields(choices)
    toggle(extras, 'combine', '追加双开关组合实验')
    input(extras, 'models', '直接对比模型 · 填写后替代配置项', '提供方/模型，提供方/模型')
    if (!f.ids.length) small(choices, '不勾选时按目标自动选取候选。模型对比请填写两个或更多模型。')
    if (lib.current || lib.previous)
      action(choices, '回滚默认配置', async () => {
        const r = await labCall('rollback', { revision: lib.revision })
        lab.lib = await labCall('catalog')
        f.base = lab.lib.current || lib.patches[0][0]
        work.output = '当前默认 · ' + r.applied
      })
    mainAction('预览执行方案', '先核对任务和用量，确认后才调用模型', async () => {
      lab.plan = await labCall('plan', f)
    })
  }
  function render() {
    clearTimeout(timer)
    body.textContent = ''
    el(body, 'style', profileCss)
    const rail = el(body, 'aside')
    el(rail, 'div', '', 'ev-brand').innerHTML =
      '<svg width="25" height="25" viewBox="0 0 32 32" aria-hidden="true"><path fill="#3769ee" d="M1 4h12l8 12-8 12H1l8-12z"/><path fill="#13b29b" d="M16 4h8l8 12-8 12h-8l8-12z"/></svg>DSH Eval'
    const main = el(body, 'div', '', 'ev-main')
    const { name, policy, records, revision, busy, detail } = data
    if (data.names.length) {
      select(
        rail,
        data.names.map((n) => [n, n]),
        name,
        (n) => {
          ability = ''
          load('show ' + n)
        },
      ).ariaLabel = '选择档案'
    }
    const tabs = el(rail, 'nav')
    for (const title of [
      ...insightPages.flatMap((t) => (t === '评测总览' ? [t, 'Agent 评测'] : [t])),
      ...(initial.insights ? ['评测实验室'] : []),
      '评测工作台',
      '纠正记录',
      '测试集',
      '评测报告',
      '实验与分析',
      ...Object.keys(advanced),
      '个人能力档案',
      '诊断结果',
      '历史趋势',
      '持续检测',
    ]) {
      if (['评测工作台', '实验与分析', '个人能力档案'].includes(title)) {
        small(tabs, title)
        continue
      }
      const button = btn(
        tabs,
        title,
        () => {
          page = title
          work.notice = ''
          work.output = ''
          work.confirm = null
          if (title === 'Agent 评测') return openAgents()
          if (title === '评测实验室') return openLab()
          if (advanced[title]) return openStudio(title)
          if (insightPages.includes(title) && work.source)
            return load(data.name ? 'show ' + data.name : 'show')
          if (title === '测试集' || title === '评测报告') task(catalog)
          else render()
        },
        title === page ? 'selected' : '',
      )
      button.ariaPressed = String(title === page)
      icon(button, title)
    }
    if (page === 'Agent 评测') return agentPanel(main)
    if (page === '评测实验室') return experimentPanel(main)
    if (insightPages.includes(page)) return insightView(main)
    if (advanced[page]) return toolsPanel(main)
    if (['纠正记录', '测试集', '评测报告'].includes(page)) {
      workspace(main)
      return
    }
    if (!data.names.length) {
      const intro = el(main, 'div', '', 'ev-empty')
      el(intro, 'h2', '开始记录能力变化')
      el(intro, 'p', '登记一次 A/B 评测，就能在这里查看诊断、比较历史成绩和一键复测。')
      el(intro, 'h3', '登记可信配置')
      btn(intro, '新建 A/B 实验', () => openStudio('A/B 实验'), 'primary')
      el(intro, 'h3', '已有 A/B 报告？')
      btn(intro, '导入历史报告', () => openStudio('A/B 实验', 'archive'))
      return
    }
    const current = records.find((r) => r.id === data.current)
    const refresh = () => load('show ' + name)
    const focus = (id) => {
      page = '诊断结果'
      load('show ' + name + ' ' + id)
    }
    const change = (op) => load(op + ' ' + name + ' ' + revision)
    const quota = el(rail, 'div', '', 'ev-quota')
    const usage = data.used + ' / ' + policy.daily
    const state = policy.paused ? '自动检测已暂停' : modes[policy.mode]
    if (data.canRun) {
      const meterTitle = row(quota)
      small(meterTitle, '今日执行')
      el(meterTitle, 'strong', usage)
      el(el(quota, 'div', '', 'ev-meter'), 'div').style.width =
        Math.min(100, (100 * data.used) / policy.daily) + '%'
      el(quota, 'div', state, 'ev-state ' + (policy.paused ? 'paused' : policy.mode === 'manual' ? '' : 'on'))
    } else small(quota, '只读档案')
    const heading = el(main, 'div', '', 'ev-head ev-flex')
    el(heading, 'h2', page)
    if (current) {
      const stamp = small(heading, date(current.at) + '　' + actions[current.source])
      stamp.title = current.model
      if (current !== records.at(-1)) btn(heading, '回到最新', refresh)
    }
    const reload = btn(heading, '', refresh, 'ev-iconbutton')
    reload.ariaLabel = reload.title = '刷新'
    icon(reload, 'refresh')
    const content = el(main, 'div', '', 'ev-scroll')
    if (busy) {
      el(content, 'div', '正在执行评测，关闭面板后仍会继续。', 'ev-banner ev-green')
      timer = setTimeout(() => {
        if (body.isConnected) refresh()
      }, 2000)
    } else if (
      data.message &&
      (!current || data.message.startsWith('未完成') || data.message.startsWith('上次'))
    )
      el(content, 'div', data.message, 'ev-banner ev-red')
    const foot = row(main, 'ev-footer')
    if (!current && page !== '持续检测') small(content, '暂无完成的对照。')
    else if (page === '诊断结果') {
      const overview = el(content, 'div', '', 'ev-overview')
      const gauge = el(overview, 'div', '', 'ev-gauge')
      gauge.style.setProperty('--rate', (current.b ?? 0) + '%')
      el(gauge, 'strong', pct(current.b))
      const intro = el(overview, 'div')
      const delta = Math.round((current.b - current.a) * 10) / 10
      el(
        intro,
        'h3',
        current.b === null
          ? '暂无有效成绩'
          : delta === 0
            ? '通过率持平'
            : '通过率' + (delta > 0 ? '提升 ' : '下降 ') + Math.abs(delta) + ' 个百分点',
      )
      el(intro, 'p', '基线 ' + pct(current.a) + '　→　候选 ' + pct(current.b))
      small(intro, current.model)
      const stats = el(overview, 'div', '', 'ev-summary')
      for (const [key, label, count, tone] of [
        ['down', '退化', current.regressed, 'ev-red'],
        ['up', '改善', current.improved, 'ev-green'],
        ['error', '错误', current.errors, 'ev-faint'],
      ]) {
        const line = el(stats, 'div', '', 'ev-flex ' + tone)
        icon(line, key, 16)
        el(line, 'span', label)
        el(line, 'strong', count)
      }
      if (current.errors || current.probeError)
        el(content, 'div', '有执行错误。主对照错误项不计入通过率，复测错误不作归因。', 'ev-banner ev-red')
      if (detail.problem) el(content, 'div', detail.problem, 'ev-banner ev-red')
      else {
        const kinds = {
          regressed: ['退化', 'down', 'ev-red'],
          error: ['执行错误', 'error', 'ev-red'],
          improved: ['改善', 'up', 'ev-green'],
          stable: ['持平', 'same', 'ev-faint'],
        }
        const title = row(content, 'ev-block-title')
        el(title, 'h3', '用例变化')
        small(
          title,
          '选中 ' + current.selected + ' / ' + current.totalCases + ' 条，每项 ' + current.trials + ' 轮',
        )
        const count = (n) => (n === null ? '—' : n + '/' + current.trials)
        let expanded = false
        for (const [kind, [label, symbol, tone]] of Object.entries(kinds)) {
          for (const c of detail.cases.filter((c) => c.status === kind)) {
            const hasNotes = c.notes.length > 0
            const line = el(content, hasNotes ? 'details' : 'div', '', 'ev-case')
            const lead = el(line, hasNotes ? 'summary' : 'div')
            icon(el(lead, 'span', label, 'ev-badge ' + tone), symbol, 15)
            const title = el(lead, 'div', '', 'ev-case-label')
            const name = c.abilities?.join('、')
            el(title, 'strong', name || c.id)
            if (name && name !== c.id) small(title, c.id)
            const pair = el(lead, 'div', '', 'ev-pair')
            const score = (n, color, results) => {
              const cell = el(pair, 'span', count(n), color)
              if (n !== null && current.trials <= 6)
                for (const [i, pass] of (results ?? []).entries())
                  el(cell, 'i', '', pass ? 'pass' : '').title =
                    '第 ' + (i + 1) + ' 轮' + (pass ? '通过' : '失败')
            }
            score(c.a, 'ev-faint', c.baseTrials)
            icon(pair, 'arrow', 16)
            score(c.b, tone, c.candidateTrials)
            icon(lead, 'expand', 16).className += ' ev-chevron'
            if (!hasNotes) continue
            line.open = !expanded
            expanded = true
            const notes = el(line, 'div', '', 'ev-notes')
            for (const n of c.notes) {
              const note = el(notes, 'div', '', 'ev-note')
              el(
                note,
                'b',
                { reproduced: '已复现', lead: '待验证', insufficient: '证据不足' }[n.status],
                n.status === 'reproduced' ? 'ev-red' : 'ev-faint',
              )
              el(note, 'strong', factorLabels.get(n.factor) || n.factor).title = n.factor
              if (n.control !== undefined) el(note, 'span', count(n.control) + ' → ' + count(n.probe))
              small(note, n.reason)
            }
          }
        }
      }
      const evidence = el(content, 'details', '', 'ev-evidence')
      const summary = el(evidence, 'summary', '配置变化与原始证据')
      icon(summary, 'evidence', 16).style.order = '-1'
      icon(summary, 'expand', 15).className += ' ev-chevron'
      small(
        evidence,
        '基线 ' +
          current.baseline.slice(0, 12) +
          '　候选 ' +
          current.candidate.slice(0, 12) +
          '　种子 ' +
          current.seed,
      )
      if (detail.changes?.length) small(evidence, detail.changes.join('、'))
      small(evidence, '复制路径在本机打开报告，可追溯每轮轨迹。')
      el(evidence, 'pre', detail.path, 'ev-path')
    } else if (page === '历史趋势') {
      const group = records.filter((r) => r.group === current.group && !r.errors)
      const chart = el(content, 'div', '', 'ev-chart')
      const header = row(chart)
      el(header, 'h3', '通过率')
      if (!data.abilities.some((k) => k.name === ability)) ability = ''
      select(header, [['', '全部能力'], ...data.abilities.map((k) => [k.name, k.name])], ability, (v) => {
        ability = v
        render()
      }).ariaLabel = '筛选能力'
      const stat = ability ? data.abilities.find((k) => k.name === ability) : data.stats
      const values = (r) => (ability ? r.skills.find((k) => k.name === ability) : r)
      if (group.length) {
        const visible = group.slice(-12)
        const plot = el(chart, 'div', '', 'ev-plot')
        for (const value of [0, 50, 100]) small(plot, pct(value)).style.bottom = value + '%'
        const xy = (r, i, key) => [((i + 0.5) * 100) / visible.length, 100 - Number(values(r)[key])]
        const path = (key) => visible.map((r, i) => xy(r, i, key).join(',')).join(' ')
        const a = path('a'),
          b = path('b')
        const start = xy(visible[0], 0, 'a')[0],
          end = 100 - start
        // Coordinates are numeric. Keep report text out of the SVG markup.
        el(plot, 'div', '', 'ev-line').innerHTML =
          '<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="ev-fill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#4178ff" stop-opacity=".2"/><stop offset="1" stop-color="#4178ff" stop-opacity=".02"/></linearGradient></defs><polygon fill="url(#ev-fill)" points="' +
          start +
          ',100 ' +
          b +
          ' ' +
          end +
          ',100"/><polyline points="' +
          b +
          '" fill="none" stroke="var(--blue)" vector-effect="non-scaling-stroke" stroke-width="2.6"/><polyline points="0,' +
          (100 - Number(values(visible[0]).a)) +
          ' ' +
          a +
          ' 100,' +
          (100 - Number(values(visible.at(-1)).a)) +
          '" fill="none" stroke="var(--stroke)" stroke-width="1.8" stroke-dasharray="5 5" vector-effect="non-scaling-stroke"/></svg>'
        const axis = el(chart, 'div', '', 'ev-axis')
        for (const [i, r] of visible.entries()) {
          const p = values(r)
          const point = btn(plot, '', () => focus(r.id))
          point.title = date(r.at) + '　' + pct(p.a) + ' → ' + pct(p.b)
          point.ariaLabel = point.title
          const marker = el(point, 'div', '', 'ev-bar' + (r === current ? ' ev-focus' : ''))
          marker.style.bottom = p.b + '%'
          if (visible.length <= 6) el(marker, 'span', pct(p.b))
          const fmt = new Date(r.at).toLocaleString('zh-CN', {
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          })
          small(axis, visible.length <= 4 ? fmt : i === 0 || i === visible.length - 1 ? fmt.slice(0, 5) : '')
        }
        const caption = row(chart, 'ev-block-title')
        const key = el(caption, 'div', '', 'ev-flex')
        el(key, 'span', '候选', 'ev-flex ev-legend')
        el(key, 'span', '基线', 'ev-flex ev-legend base')
        small(
          caption,
          stat.count +
            ' 次可比　范围 ' +
            pct(stat.min) +
            ' – ' +
            pct(stat.max) +
            (stat.delta === null
              ? '　再测一次即可比较'
              : '　最近变化 ' + (stat.delta > 0 ? '+' : '') + stat.delta + ' 个百分点'),
        )
      } else small(chart, '此组尚无有效对照，执行错误不计入趋势。')
      const title = row(content, 'ev-block-title')
      el(title, 'h3', '全部记录')
      small(title, '图中仅显示同组最近 12 次有效对照')
      for (const r of [...records].reverse()) {
        const same = r.group === current.group
        const p = same ? values(r) : r
        const line = btn(
          content,
          date(r.at),
          () => focus(r.id),
          'ev-history' + (r === current ? ' ev-active' : ''),
        )
        small(line, actions[r.source] + (same ? '' : ' · 不同组，显示总分'))
        el(line, 'span', pct(p.a) + ' → ' + pct(p.b))
        el(
          line,
          'b',
          r.errors ? '含错误' : p.regressed + ' 项退化',
          r.errors || p.regressed ? 'ev-red' : 'ev-green',
        )
        icon(line, 'right', 16)
      }
      small(content, '按同一基线、测试集、选例、种子和轮次分组。点击时间点或记录查看当次诊断。')
    } else {
      const head = row(content)
      el(head, 'h3', policy.paused ? '自动检测已暂停' : modes[policy.mode])
      if (data.canRun && policy.mode !== 'manual')
        btn(head, policy.paused ? '恢复检测' : '暂停检测', () =>
          change(policy.paused ? 'resume' : 'pause'),
        ).disabled = busy
      if (data.canRun) {
        const opts = el(content, 'div', '', 'ev-opts')
        let mode = policy.mode
        const options = []
        const hints = { manual: '点击复测时执行', change: '文件内容变化后执行', interval: '按固定间隔执行' }
        for (const [key, label] of Object.entries(modes)) {
          const option = btn(opts, label, () => {
            mode = key
            sync()
          })
          option.disabled = busy
          icon(option, key, 21)
          small(option, hints[key])
          options.push([key, option])
        }
        const hint = el(content, 'div', '', 'ev-callout')
        const input = (title, tip, value, max, unit) => {
          const line = row(content, 'ev-setting')
          const label = el(line, 'label', title)
          small(label, tip)
          const wrap = el(line, 'div', '', 'ev-flex')
          const field = el(wrap, 'input')
          Object.assign(field, { value, type: 'number', min: 1, max, ariaLabel: title, disabled: busy })
          small(wrap, unit)
          return field
        }
        const minutes = input('间隔或冷却时间', '从上次检测完成时开始计算', policy.minutes, 43200, '分钟')
        const daily = input(
          '每日执行上限',
          '手动和自动共用额度，每天 00:00 UTC 重置',
          policy.daily,
          1000000,
          '次',
        )
        function sync() {
          for (const [key, button] of options) {
            button.className = mode === key ? 'selected' : ''
            button.ariaPressed = String(mode === key)
          }
          minutes.disabled = busy || mode === 'manual'
          hint.textContent = {
            manual: '不会自动执行。需要对比时，点击「一键复测」。',
            change: '只监控已登记的候选补丁。文件变化后会执行新内容，请确保路径可信。',
            interval: '达到设定间隔后，自动对比已登记的基线和候选配置。',
          }[mode]
        }
        sync()
        small(content, 'DSH 或 profile watch 运行时每 30 秒检查一次。暂停不会中断已启动的评测。')
        const saveRow = row(content, 'ev-block-title')
        small(saveRow, data.message)
        btn(
          saveRow,
          '保存设置',
          () => load(['set', name, revision, mode, minutes.value, daily.value].join(' ')),
          'primary',
        ).disabled = busy
      }
    }
    if (data.canRun) {
      const info = small(foot, '')
      el(info, 'span', '今日 ' + usage + ' · ' + state + '　', 'ev-mobile')
      el(info, 'span', '使用最新登记配置，最多执行 ' + data.maximum + ' 次，可能产生费用。')
      const disabled = data.maximum > policy.daily - data.used
      const run = btn(
        foot,
        busy ? '复测中…' : disabled ? '今日额度不足' : '一键复测',
        () => {
          page = '诊断结果'
          change('rerun')
        },
        'primary',
      )
      icon(run, 'run', 17)
      run.disabled = busy || disabled
    } else {
      small(foot, '只读档案 · 登记可信配置后可复测')
      btn(foot, '登记 A/B 配置', () => openStudio('A/B 实验'), 'primary')
    }
  }
  render()
}
