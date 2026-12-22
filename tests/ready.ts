// Made-up people for the browser checks have finished setting up their account, so the app opens straight away for them.
import { run } from '../server/db.ts'
export function settle() {
  run("UPDATE staff SET photo=COALESCE(photo,'none'), emergency_name=COALESCE(emergency_name,'Demo Kin'), emergency_phone=COALESCE(emergency_phone,'08030000000'), emergency_relation=COALESCE(emergency_relation,'Parent'), address=COALESCE(address,'1 Demo Close'), city=COALESCE(city,'Ikeja'), state=COALESCE(state,'Lagos'), lat=COALESCE(lat,6.6), lon=COALESCE(lon,3.35), pinned=1, birthday=COALESCE(birthday,'1995-04-12'), telegram=COALESCE(telegram,'@demo'), whatsapp=COALESCE(whatsapp,'08030000001'), skills=COALESCE(skills,'[\"Bookkeeping\"]'), english=COALESCE(english,'Fluent'), internet=COALESCE(internet,'Fibre'), power=COALESCE(power,'Inverter'), computer=COALESCE(computer,'Laptop')")
}
