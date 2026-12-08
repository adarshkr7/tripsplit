export type TravelMode = 'car' | 'bus' | 'train' | 'flight' | 'bike' | 'walking';

export type ExpenseCategory =
  | 'stay'
  | 'food'
  | 'transport'
  | 'activities'
  | 'shopping'
  | 'other';

export type SplitType = 'equal' | 'exact' | 'shares' | 'percentage';

export type OverrideReason = 'late_joiner_override' | 'early_leaver_override';

export interface TripMember {
  id: string;
  trip_id: string;
  user_id: string | null;
  display_name: string;
  role: 'admin' | 'member';
  upi_id: string | null;
  joined_at: string; // YYYY-MM-DD
  left_at: string | null; // YYYY-MM-DD
  status: 'active' | 'left';
}

export interface RouteStop {
  id: string;
  trip_id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  sort_key: string;
  arrival_at: string | null;
  departure_at: string | null;
  stay_duration_mins: number | null;
  notes: string | null;
  version: number;
}

export interface RouteLeg {
  id: string;
  trip_id: string;
  from_stop_id: string;
  to_stop_id: string;
  travel_mode: TravelMode;
  distance_km: number | null;
  duration_mins: number | null;
  polyline_geojson: unknown | null;
  version: number;
}

export interface Expense {
  id: string;
  trip_id: string;
  stop_id: string | null;
  title: string;
  category: ExpenseCategory;
  expense_date: string; // YYYY-MM-DD
  paid_by_member_id: string;
  split_type: SplitType;
  is_fixed_cost: boolean;
  amount_minor: number; // integer minor units in base currency
  original_currency: string;
  original_amount_minor: number;
  fx_rate: number;
  version: number;
  created_at?: string;
}

export interface ExpenseSplit {
  id?: string;
  expense_id: string;
  member_id: string;
  share_minor: number;
  override_reason: OverrideReason | null;
}

export interface SettlementRecord {
  id: string;
  trip_id: string;
  from_member_id: string;
  to_member_id: string;
  amount_minor: number;
  status: 'pending' | 'paid';
  payment_method: 'upi' | 'cash' | 'bank';
  reference_note: string | null;
  paid_at: string;
}

export interface MemberBalance {
  memberId: string;
  displayName: string;
  upiId: string | null;
  paidMinor: number; // expenses paid + settlements sent
  consumedMinor: number; // expense splits owed + settlements received
  expensePaidMinor: number; // pure expenses paid (for Paid vs Consumed chart)
  expenseConsumedMinor: number; // pure expense consumption (for Paid vs Consumed chart)
  netMinor: number; // > 0 means owed money, < 0 means owes money
}

export interface TransferInstruction {
  fromMemberId: string;
  fromName: string;
  toMemberId: string;
  toName: string;
  toUpiId: string | null;
  amountMinor: number;
}

export interface SettlementAnalysis {
  balances: MemberBalance[];
  transfers: TransferInstruction[];
  rawDebtCount: number;
  rawDebts: TransferInstruction[];
  algorithmUsed: 'exact_dp' | 'greedy';
  totalTripSpendMinor: number;
}
