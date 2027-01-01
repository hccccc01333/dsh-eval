/** Script-free comparison shell shared by the DSH chat export and native runs. */
export const visualStyle = `
:root{--bg:#f2f5fa;--fg:#182b44;--muted:#546681;--accent:#385ac8;--line:#dce4f0;--good:#087662;--bad:#b03346;--ink:#172e52;--tint:#edf2fd}
body{font-family:"Segoe UI Variable","Microsoft YaHei UI","PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
main{max-width:1120px;padding-top:24px}
a{color:var(--accent);text-underline-offset:3px}
.mast,.pair,.meter,.switches,.blocktitle{display:flex;align-items:center;gap:14px}
.mast{margin:0 0 20px;font-size:19px;letter-spacing:-.45px}
.mast svg{width:32px;height:32px}
.mast .stamp{margin-left:auto;font-size:12px;letter-spacing:0;color:var(--muted)}
.mast nav{display:flex;gap:20px;font-size:13px;margin-left:18px}
.mast nav a{text-decoration:none;color:var(--muted)}
.mast nav a:hover{text-decoration:underline}
.pair{background:var(--ink);color:white;border-radius:18px;padding:30px 34px;gap:6%;justify-content:space-between;position:relative}
.pair h1{font-size:27px;line-height:1.35;letter-spacing:-.6px;margin:0 0 10px}
.pair p{color:#c7d5ed;margin:4px 0;font-size:13px}
.pair .scores{width:50%;min-width:310px}
.meter{display:grid;grid-template-columns:88px 1fr 78px;gap:10px;font-size:13px;margin:10px 0}
.meter strong{font-size:21px;text-align:right;font-weight:600}
.meter i{background:#30496d;height:12px;display:block;border-radius:4px;overflow:hidden}
.meter b{display:block;height:100%;background:#93b5ff;border-radius:4px}
.meter:last-child b{background:#50d5bb}
.pair+.sub{margin:12px 0}
.blocktitle{justify-content:space-between;flex-wrap:wrap;margin:26px 0 13px}
.blocktitle h2{margin:0;font-size:19px}
.small{color:var(--muted);font-size:12px}
summary{cursor:pointer}summary:focus-visible,a:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.panel{background:var(--card);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.panel>summary{font-weight:600;padding:16px 20px}
.panel>summary:hover,.scenario summary:hover{background:var(--tint)}
.panel+.panel{margin-top:14px}
details.panel[open]>summary{border-bottom:1px solid var(--line)}
.panel .table-wrapper{border-radius:0}
.panel table{border:0}
td,th{padding:12px 16px;overflow-wrap:anywhere}
th{background:var(--tint);text-transform:none}
td code{font-size:12px}
.switches{gap:4px;flex-wrap:wrap}
.switches label{position:relative;cursor:pointer;color:var(--muted);padding:6px 11px;border-radius:7px;font-size:13px}
.switches input{position:absolute;opacity:0;inset:0;width:100%;height:100%;margin:0;cursor:pointer}
.switches label:has(:focus-visible){outline:2px solid var(--accent)}
.switches label:has(:checked){background:var(--accent);color:#fff}
.scenario summary{display:grid;grid-template-columns:90px minmax(0,1fr) 62px 20px 62px 18px;gap:10px;align-items:center;padding:17px 20px;list-style:none}
.scenario summary:after{content:'⌄';font-size:18px;color:var(--muted);text-align:center}
.scenario[open] summary:after{transform:rotate(180deg)}
.scenario summary strong{font-size:15px;font-weight:600;overflow-wrap:anywhere}
.scenario summary code{display:block;margin-top:3px;color:var(--muted);font-size:11px;font-weight:400}
.scenario+.scenario{border-top:1px solid var(--line)}
.scenario .mark{text-align:center;font-size:12px;font-weight:600;padding:5px;border-radius:6px;background:var(--tint);color:var(--muted)}
.scenario.improved .mark{background:#dff6ee;color:#066454}
.scenario.regressed .mark,.scenario.error .mark{background:#fce5e8;color:#a0263c}
.scenario summary b{font-size:16px;text-align:center}
.scenario td{min-width:120px;vertical-align:top;line-height:1.9}
.scenario td:first-child{min-width:60px;width:12%}
.scenario a{font-size:12px}
.trials:has(#improved:checked) .scenario:not(.improved),.trials:has(#regressed:checked) .scenario:not(.regressed),.trials:has(#stable:checked) .scenario:not(.stable),.trials:has(#error:checked) .scenario:not(.error){display:none}
.trials .small{margin:10px 2px}
.analytics{margin-top:24px}
.analytics>summary{font-size:16px;font-weight:600;padding:15px 0;color:var(--accent)}
.analytics h1{font-size:19px}
.panel .small{padding:0 16px}
@media(prefers-color-scheme:dark){:root{--bg:#101928;--fg:#e8eef7;--card:#172339;--line:#2b3a53;--tint:#24344d;--muted:#a9b9d1;--accent:#98baff;--good:#6ae1c4;--bad:#ff9cab}.switches label:has(:checked){color:#112044}}
@media(max-width:720px){main{padding:16px 12px}.mast nav{display:none}.pair{display:block;padding:20px}.pair h1{font-size:22px}.pair .scores{width:100%;min-width:0}.meter{grid-template-columns:76px 1fr 63px}.meter strong{font-size:17px}.scenario summary{padding:14px 12px;grid-template-columns:66px 1fr 32px 12px 32px 12px;gap:5px}.scenario summary strong{font-size:13px}.scenario summary b{font-size:13px}.scenario summary code{overflow-wrap:anywhere}.switches label{padding:5px 7px}.mast .stamp{font-size:11px}td,th{padding:9px 10px}}
`
