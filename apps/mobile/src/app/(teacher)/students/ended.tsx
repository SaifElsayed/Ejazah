// T051 (FR-391): the `(teacher)/students/ended` route; 002:T266: a link to it lands on the ended half of
// «طلابي».
import { EndedHalfLink } from '../../../features/shared/screen/halves';

export default function Route() {
  return <EndedHalfLink pathname="/(teacher)/(tabs)/students" />;
}
