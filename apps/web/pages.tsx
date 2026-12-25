import { Tasks, Templates, Shifts, Accounts, Team, Audit } from './work'
import { Fans, Inbox } from './inbox'
import { Vault, Planning, Rules } from './studio'
import { Dashboard, Money, Traffic } from './finance'
const pages: Record<string, React.ComponentType> = {
  home: Dashboard,
  stats: () => <Dashboard stats />,
  money: Money,
  traffic: Traffic,
  calendar: Planning,
  campaigns: () => <Planning mass />,
  rules: Rules,
  vault: Vault,
  inbox: Inbox,
  fans: Fans,
  tasks: Tasks,
  shifts: Shifts,
  accounts: Accounts,
  team: Team,
  audit: Audit,
  scripts: Templates,
}
export function Pages({ path }: { path: string }) {
  const Component = pages[path]
  return <Component />
}
