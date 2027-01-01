import { MealApp } from "@/components/meal-app";
import { AccountGate } from "@/components/account-gate";

export default function Home() {
  return <AccountGate><MealApp /></AccountGate>;
}
