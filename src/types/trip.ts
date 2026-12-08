import type {
  Expense,
  ExpenseComment,
  ExpenseSplit,
  ExpenseSplitAdjustment,
  ReconciliationEvent,
  RouteLeg,
  RouteStop,
  SettlementRecord,
  TripMember,
} from '@/lib/finance/types';

export interface Trip {
  id: string;
  name: string;
  origin: string;
  destination: string;
  start_date: string;
  end_date: string;
  base_currency: string;
  join_code: string;
  status: 'active' | 'closed';
  budget_minor: number | null;
  is_demo: boolean;
  version: number;
  created_by: string;
  created_at: string;
}

export interface TripActivity {
  id: string;
  trip_id: string;
  actor_member_id: string | null;
  action_type: string;
  summary: string;
  created_at: string;
}

export type {
  Expense,
  ExpenseComment,
  ExpenseSplit,
  ExpenseSplitAdjustment,
  ReconciliationEvent,
  RouteLeg,
  RouteStop,
  SettlementRecord,
  TripMember,
};
