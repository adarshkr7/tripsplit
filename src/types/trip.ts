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
  meta?: Record<string, unknown>;
  created_at: string;
}

export interface PlaceholderMember {
  id: string;
  trip_id: string;
  trip_member_id: string | null;
  display_name: string;
  joined_at: string | null;
  upi_vpa: string | null;
  user_id: string | null;
  claimed_at: string | null;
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
