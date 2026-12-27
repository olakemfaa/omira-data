export const defaultTabs = [
  '/sales/hub','/sales/log','/sales/dialer','/sales/manual','/r/campaigns','/r/leads','/sales/pipeline',
  '/sales/calendar','/r/followups','/sales/calls','/sales/setting','/r/coaching',
  '/r/proposals','/sales/playbook','/data','/data/finder','/r/clients','/r/complaints',
  '/r/quality','/r/ops_calls','/r/tasks','/map','/stats','/chat',
]
export type ProfileInfo = { active: 'omira' | 'icl'; access: boolean; tabs: string[]; /** May open the Naijomi profile. */ naijomi: boolean }
export type ProfileSettings = { tabs: string[]; members: string[]; version: number }
