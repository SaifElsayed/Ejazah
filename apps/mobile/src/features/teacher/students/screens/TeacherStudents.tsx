// T051 (FR-391, FR-393; screens.md §14): «طلابي», its active tab: the teacher's confirmed enrollments
// by next session, searchable by the student's name on the server. No student yet, and no search, is
// `TeacherStudentsEmpty`.
import { Halves, useHalf } from '../../../shared/screen/halves';
import { StudentList } from '../components/StudentList';
import { TeacherStudentsEmpty } from './TeacherStudentsEmpty';
import { TeacherStudentsEnded } from './TeacherStudentsEnded';

export function TeacherStudents() {
  const [half, setHalf] = useHalf();
  return (
    <Halves
      half={half}
      active={
        <StudentList
          tab="active"
          onTab={setHalf}
          whenNone={{ screen: <TeacherStudentsEmpty onTab={setHalf} /> }}
        />
      }
      ended={<TeacherStudentsEnded onTab={setHalf} />}
    />
  );
}
