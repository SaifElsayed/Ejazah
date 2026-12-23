// T050 (FR-390): the `(student)/enrollments/ended` route; 002:T266: a link to it lands on the ended half
// of «اشتراكاتي».
import { EndedHalfLink } from '../../../features/shared/screen/halves';

export default function Route() {
  return <EndedHalfLink pathname="/(student)/(tabs)/enrollments" />;
}
