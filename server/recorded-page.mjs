// Select the original demo unchanged until a real source batch has been accepted.
export function recordedPage(html) {
  return html.replace('<script src="/expenses-integration.js"></script>', '<script>window.renderConnectedExpenses=()=>{};window.renderConnectedBudgets=()=>{};window.renderConnectedSponsorship=()=>{};</script>\n<script type="module" src="/recorded-integration.js"></script>')
    .replace('<script src="/budgets-integration.js"></script>','')
    .replace('<script src="/sponsorship-integration.js"></script>','')
    .replace('<script type="module" src="/unified-finance.js"></script>','')
    .replace(/<div class="filter" style="margin-bottom:14px"><select class="select" id="vyear"[\s\S]*?<\/select><\/div>/,'')
    .replace('class="app"','class="app recorded-workspace"')
    .replace('Demonstration data only.','Team source records.');
}
