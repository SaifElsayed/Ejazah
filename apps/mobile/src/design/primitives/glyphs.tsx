// T032: the drawing behind every icon name of the registry (`icons.ts`, ADR 0020 D1). All but two are
// Lucide's, imported one by one so the bundle carries only these; the two brand marks the sign-in
// buttons require are drawn here as the registry draws them (`packages/tokens/icons.json`), Google's
// four colours from its brand tokens, and so are the drawings of our own (T199: the logo's mark).
// The `satisfies` clause refuses a registry name without a drawing, so a new icon in `icons.json`
// fails the typecheck until it is mapped here.
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  Ban,
  Bell,
  BellOff,
  Book,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleX,
  Clock,
  Copy,
  CreditCard,
  Download,
  EllipsisVertical,
  ExternalLink,
  Eye,
  EyeOff,
  File,
  FileText,
  Filter,
  Flag,
  Globe,
  GraduationCap,
  GripVertical,
  Hourglass,
  House,
  Image,
  Info,
  KeyRound,
  Landmark,
  Layers,
  Link,
  List,
  Lock,
  LogOut,
  type LucideIcon,
  Mail,
  MessageSquare,
  Mic,
  MicOff,
  Minus,
  Moon,
  Paperclip,
  PenLine,
  Pencil,
  PhoneOff,
  Plus,
  Presentation,
  QrCode,
  RefreshCw,
  RotateCcw,
  Scale,
  ScreenShare,
  ScreenShareOff,
  Search,
  Share,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Star,
  Sun,
  SwitchCamera,
  Trash,
  TriangleAlert,
  Upload,
  User,
  UserCheck,
  Users,
  UserX,
  Video,
  VideoOff,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react-native';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

import { useTheme } from '../theme';
import type { ColorToken } from '../tokens';
import type { IconName } from './types';

/** The two brand marks, drawn by `BrandGlyph`. */
export type BrandIcon = 'apple' | 'google';

/**
 * The drawings of our own: the logo's mark (T199, `MarkGlyph`), three icons (T198, `DrawnGlyph`) and
 * the tab bar's forms of three Lucide icons (the owner's answer of 2026-12-13, `DrawnGlyph`).
 */
export type DrawnIcon =
  | 'logo-mark'
  | 'logo-mark-knockout'
  | 'split'
  | 'users3'
  | 'cards'
  | 'tab-user'
  | 'tab-search'
  | 'tab-clock'
  | 'tab-dues';

export const lucideGlyphs = {
  'shield-check': ShieldCheck,
  users: Users,
  mail: Mail,
  'chevron-right': ChevronRight,
  'chevron-left': ChevronLeft,
  'arrow-left': ArrowLeft,
  'arrow-right': ArrowRight,
  'arrow-up': ArrowUp,
  eye: Eye,
  clock: Clock,
  book: Book,
  award: Award,
  'alert-circle': AlertCircle,
  bell: Bell,
  house: House,
  search: Search,
  user: User,
  check: Check,
  upload: Upload,
  x: X,
  lock: Lock,
  star: Star,
  'credit-card': CreditCard,
  smartphone: Smartphone,
  'qr-code': QrCode,
  file: File,
  download: Download,
  calendar: Calendar,
  layers: Layers,
  plus: Plus,
  'grip-vertical': GripVertical,
  landmark: Landmark,
  mic: Mic,
  'video-off': VideoOff,
  'message-square': MessageSquare,
  'phone-off': PhoneOff,
  paperclip: Paperclip,
  trash: Trash,
  'user-check': UserCheck,
  flag: Flag,
  'sliders-horizontal': SlidersHorizontal,
  list: List,
  'log-out': LogOut,
  filter: Filter,
  'external-link': ExternalLink,
  activity: Activity,
  ban: Ban,
  'chevron-down': ChevronDown,
  pencil: Pencil,
  'pen-line': PenLine,
  'wifi-off': WifiOff,
  video: Video,
  'mic-off': MicOff,
  'refresh-cw': RefreshCw,
  info: Info,
  'file-text': FileText,
  'triangle-alert': TriangleAlert,
  'eye-off': EyeOff,
  'user-x': UserX,
  'rotate-ccw': RotateCcw,
  globe: Globe,
  share: Share,
  'key-round': KeyRound,
  hourglass: Hourglass,
  'circle-check': CircleCheck,
  'circle-x': CircleX,
  scale: Scale,
  copy: Copy,
  'ellipsis-vertical': EllipsisVertical,
  'bell-off': BellOff,
  link: Link,
  camera: Camera,
  image: Image,
  // 002:T231: the icons the frames of DC-A name.
  'graduation-cap': GraduationCap,
  presentation: Presentation,
  sun: Sun,
  moon: Moon,
  'switch-camera': SwitchCamera,
  'screen-share': ScreenShare,
  'screen-share-off': ScreenShareOff,
  'volume-2': Volume2,
  minus: Minus,
} as const satisfies Record<Exclude<IconName, BrandIcon | DrawnIcon>, LucideIcon>;

const APPLE =
  'M16.37 12.6c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.7-3.18-1.72-1.35-.14-2.64.8-3.33.8-.69 0-1.74-.78-2.86-.76-1.47.02-2.83.86-3.59 2.17-1.53 2.65-.39 6.58 1.1 8.73.73 1.05 1.6 2.23 2.73 2.19 1.1-.04 1.51-.71 2.84-.71 1.32 0 1.7.71 2.86.69 1.18-.02 1.93-1.07 2.65-2.13.84-1.22 1.18-2.4 1.2-2.46-.03-.01-2.3-.88-2.32-3.49zM14.2 6.13c.6-.73 1.01-1.75.9-2.76-.87.04-1.92.58-2.54 1.31-.56.64-1.05 1.67-.92 2.66.97.08 1.96-.49 2.56-1.21z';

const GOOGLE: readonly (readonly [ColorToken, string])[] = [
  [
    'brand-google-blue',
    'M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z',
  ],
  [
    'brand-google-green',
    'M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z',
  ],
  [
    'brand-google-yellow',
    'M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z',
  ],
  [
    'brand-google-red',
    'M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z',
  ],
];

const VIEW_BOX = '0 0 24 24';

/** A brand mark at `size`: Apple's in `color`, Google's in its four brand colours. */
export function BrandGlyph({
  name,
  size,
  color,
  colours,
}: {
  readonly name: 'apple' | 'google';
  readonly size: number;
  readonly color: string;
  readonly colours: Readonly<Record<ColorToken, string>>;
}) {
  return (
    <Svg width={size} height={size} viewBox={VIEW_BOX} fill={color} stroke="none">
      {name === 'apple' ? (
        <Path d={APPLE} fill={color} />
      ) : (
        GOOGLE.map(([token, d]) => <Path key={token} d={d} fill={colours[token]} />)
      )}
    </Svg>
  );
}

// T199 (ADR 0030 D1, D4): the logo's mark, the mihrab and the mushaf with no word, as the mock-up
// draws it (`LOGO` in docs/design/redesign/app.js), in the frame of the home tab's circle: the
// circle is the frame, and the mark takes 34 of its 58 as drawn there. The knockout is that circle
// with the mark cut out (even-odd), for the green circle of the active home tab. The registry draws
// both the same way (`logo-mark`, `logo-mark-knockout` in packages/tokens/icons.json).
const MARK_RADIUS = 1365;
const MARK_CENTRE = { x: 1024, y: 973 } as const;
export const MARK_VIEW_BOX = `${MARK_CENTRE.x - MARK_RADIUS} ${MARK_CENTRE.y - MARK_RADIUS} ${2 * MARK_RADIUS} ${2 * MARK_RADIUS}`;
export const MARK_PATH =
  'M 1023 195.8 C 1023 197.2, 1009.7 218.9, 1001.9 230.2 C 985.7 253.6, 970.6 269.2, 944.5 289.5 C 922.6 306.5, 898.3 319.9, 858 337 C 813.5 355.9, 799.1 362.6, 779 373.8 C 762.4 383, 746.8 393.6, 719 414.4 C 706.7 423.6, 682.8 446.9, 672.9 459.3 C 648.1 490.2, 628.3 529.5, 625 554.1 C 623 569.4, 623.1 569, 620.7 569 C 617.5 569, 595.7 574.6, 587.2 577.6 C 545.6 592.2, 506.3 625.5, 482.1 666.5 C 467.9 690.4, 458.8 719.2, 453.3 757 C 451.8 767.5, 451.6 792.5, 451.3 1038 C 451.1 1186.2, 451.3 1323.3, 451.8 1342.5 C 452.6 1374.8, 452.8 1377.8, 454.6 1381.4 L 456.7 1385.3 458.7 1382.4 C 461.3 1378.7, 515.4 1284.2, 517.7 1279.2 C 519.4 1275.7, 519.5 1262.5, 519.2 1038 C 519 880.3, 519.3 795.9, 520 786.7 C 523.8 735.9, 542.1 697.6, 576.7 667.9 C 590 656.4, 599.8 649.9, 613.4 643.5 C 636.3 632.6, 656.5 626.5, 680.1 623.4 L 693.7 621.7 693.2 603.6 C 692.2 563, 701.3 535.7, 725.9 506.1 C 740 489, 756.7 474.9, 783.8 457.2 C 795.9 449.3, 846.4 424.6, 875 412.5 C 896.1 403.6, 936.2 383.7, 950 375.2 C 976.6 358.9, 1000.3 338.5, 1017.4 317.3 C 1020.6 313.3, 1023.6 310, 1024 310 C 1024.4 310, 1027.4 313.3, 1030.6 317.3 C 1047.7 338.5, 1071.4 358.9, 1098 375.2 C 1111.8 383.7, 1151.9 403.6, 1173 412.5 C 1201.6 424.6, 1252.1 449.3, 1264.2 457.2 C 1291.3 474.9, 1308 489, 1322.1 506.1 C 1346.7 535.7, 1355.8 563, 1354.8 603.6 L 1354.3 621.7 1367.9 623.4 C 1391.5 626.5, 1411.7 632.6, 1434.6 643.5 C 1448.2 649.9, 1458 656.4, 1471.3 667.9 C 1505.9 697.6, 1524.2 735.9, 1528 786.7 C 1528.7 795.9, 1529 880.3, 1528.8 1038 C 1528.5 1262.5, 1528.6 1275.7, 1530.3 1279.2 C 1532.6 1284.2, 1586.7 1378.7, 1589.3 1382.4 L 1591.3 1385.3 1593.4 1381.4 C 1595.2 1377.8, 1595.5 1374.8, 1596.2 1342.5 C 1596.7 1323.3, 1596.9 1186.2, 1596.7 1038 C 1596.4 792.5, 1596.2 767.5, 1594.7 757 C 1589.2 719.2, 1580.1 690.4, 1565.9 666.5 C 1541.7 625.5, 1502.4 592.2, 1460.8 577.6 C 1452.3 574.6, 1430.5 569, 1427.3 569 C 1424.9 569, 1425 569.4, 1423 554.1 C 1419.7 529.5, 1399.9 490.2, 1375.1 459.3 C 1365.2 446.9, 1341.3 423.6, 1329 414.4 C 1301.2 393.6, 1285.6 383, 1269 373.8 C 1248.9 362.6, 1234.5 355.9, 1190 337 C 1149.7 319.9, 1125.4 306.5, 1103.5 289.5 C 1077.4 269.2, 1062.3 253.6, 1046.1 230.2 C 1038.3 218.9, 1025 197.2, 1025 195.8 C 1025 195.4, 1024.5 195, 1024 195 C 1023.5 195, 1023 195.4, 1023 195.8 M 671 1174 C 661 1175, 652.9 1177.4, 650.3 1180.2 C 647.5 1183.3, 646.6 1185.2, 628.5 1226.5 C 619.8 1246.3, 605.8 1278.3, 597.2 1297.5 C 580.9 1334.5, 578.7 1339.8, 579.5 1341 C 579.7 1341.4, 586.1 1342, 593.7 1342.4 C 623.5 1343.9, 677.3 1349.8, 709.3 1355.1 C 767.9 1364.7, 837.6 1383.8, 892.5 1405.3 C 931.8 1420.6, 976.8 1442.9, 1006 1461.3 C 1011.2 1464.6, 1017.4 1468.4, 1019.8 1469.7 L 1024 1472.2 1028.3 1469.7 C 1030.6 1468.4, 1036.8 1464.6, 1042 1461.3 C 1071.2 1442.9, 1116.2 1420.6, 1155.5 1405.3 C 1210.4 1383.8, 1280.1 1364.7, 1338.7 1355.1 C 1370.7 1349.8, 1424.5 1343.9, 1454.3 1342.4 C 1461.9 1342, 1468.3 1341.4, 1468.5 1341 C 1469.3 1339.8, 1467.1 1334.5, 1450.8 1297.5 C 1442.3 1278.3, 1428.2 1246.3, 1419.5 1226.5 C 1400.8 1183.7, 1399.8 1181.8, 1396.5 1179.2 C 1390.1 1174.1, 1366.8 1172.1, 1335 1173.9 C 1295 1176.2, 1268.6 1179.8, 1237.1 1187.6 C 1185.8 1200.3, 1136.6 1219.7, 1096.3 1243.3 C 1071.5 1257.8, 1057.7 1268.3, 1038.3 1287.4 L 1024 1301.4 1009.8 1287.4 C 995.3 1273.2, 984.9 1264.6, 970.7 1255.1 C 950.7 1241.7, 920.2 1225.7, 893.1 1214.3 C 859.9 1200.4, 805.5 1184.6, 775 1180.1 C 736.5 1174.4, 693.4 1171.9, 671 1174 M 601.4 1202 C 595.1 1202.9, 590 1205.3, 586.8 1208.8 C 584.3 1211.5, 567 1241.3, 514.4 1333.5 C 480.9 1392.3, 478 1397.9, 478 1403 C 478 1407.5, 482 1413, 486.7 1414.9 C 488.3 1415.5, 502.6 1418.9, 518.5 1422.4 C 557.7 1431.2, 576.4 1435.6, 616.5 1445.5 C 659.9 1456.3, 740.3 1478.5, 773 1488.8 C 781.5 1491.5, 800.9 1497.6, 816 1502.3 C 873.8 1520.4, 959 1550.1, 959 1552 C 959 1553.4, 943.1 1557.1, 934.8 1557.7 C 924.1 1558.4, 915.1 1556.7, 886.7 1548.6 C 858.1 1540.4, 849.5 1538.6, 838.5 1538.6 C 823 1538.5, 821.7 1539.2, 735.5 1589.5 C 727.8 1594, 713.6 1602.1, 704 1607.5 C 694.4 1612.9, 682.5 1619.8, 677.6 1622.7 C 656.6 1635.5, 566.1 1687.5, 537.5 1703.2 C 514.9 1715.7, 500.4 1725.3, 497.9 1729.4 C 493.9 1735.9, 496.5 1746, 503 1749.2 C 506.2 1750.9, 512.1 1751, 582.1 1751 C 663.6 1751, 662.4 1751.1, 668.9 1745.8 C 670.5 1744.5, 675.6 1739, 680.3 1733.4 C 691 1721, 698.6 1714.5, 716.5 1702.5 C 744.8 1683.6, 762.9 1673.9, 805.5 1654.5 C 839.3 1639.2, 900.9 1614.6, 973.8 1587.2 L 1024 1568.3 1074.3 1587.2 C 1147.1 1614.6, 1208.7 1639.2, 1242.5 1654.5 C 1285.1 1673.9, 1303.2 1683.6, 1331.5 1702.5 C 1349.4 1714.5, 1357 1721, 1367.7 1733.4 C 1372.4 1739, 1377.5 1744.5, 1379.1 1745.8 C 1385.6 1751.1, 1384.4 1751, 1465.9 1751 C 1535.9 1751, 1541.8 1750.9, 1545 1749.2 C 1551.5 1746, 1554.1 1735.9, 1550.1 1729.4 C 1547.6 1725.3, 1533.1 1715.7, 1510.5 1703.2 C 1481.9 1687.5, 1391.4 1635.5, 1370.4 1622.7 C 1365.5 1619.8, 1353.6 1612.9, 1344 1607.5 C 1334.4 1602.1, 1320.2 1594, 1312.5 1589.5 C 1226.3 1539.2, 1225 1538.5, 1209.5 1538.6 C 1198.5 1538.6, 1189.9 1540.4, 1161.3 1548.6 C 1132.9 1556.7, 1123.9 1558.4, 1113.2 1557.7 C 1104.9 1557.1, 1089 1553.4, 1089 1552 C 1089 1550.1, 1174.2 1520.4, 1232 1502.3 C 1247.1 1497.6, 1266.5 1491.5, 1275 1488.8 C 1307.7 1478.5, 1388.1 1456.3, 1431.5 1445.5 C 1471.6 1435.6, 1490.3 1431.2, 1529.5 1422.4 C 1545.5 1418.9, 1559.7 1415.5, 1561.3 1414.9 C 1566 1413, 1570 1407.5, 1570 1403 C 1570 1397.9, 1567.1 1392.3, 1533.6 1333.5 C 1470.4 1222.6, 1463.9 1211.5, 1460 1207.9 C 1455.3 1203.6, 1451.1 1202.3, 1439.6 1201.4 L 1430.8 1200.7 1431.5 1203.1 C 1433.3 1208.6, 1445.6 1237.6, 1452 1251 C 1455.8 1259, 1463.6 1275.8, 1469.3 1288.5 C 1475.1 1301.2, 1484.1 1320.8, 1489.4 1332.3 C 1494.7 1343.7, 1499.2 1354.1, 1499.6 1355.4 C 1500.7 1359.8, 1498.4 1360.6, 1481.3 1361.9 C 1403.5 1367.9, 1357.8 1374.4, 1301.7 1387.6 C 1209.5 1409.2, 1116.9 1444.7, 1044 1486.4 C 1033.8 1492.2, 1024.8 1497, 1024 1497 C 1023.2 1497, 1014.2 1492.2, 1004 1486.4 C 931.1 1444.7, 838.5 1409.2, 746.3 1387.6 C 690.2 1374.4, 644.5 1367.9, 566.7 1361.9 C 549.6 1360.6, 547.3 1359.8, 548.4 1355.4 C 548.8 1354.1, 553.4 1343.7, 558.6 1332.3 C 563.9 1320.8, 572.9 1301.2, 578.7 1288.5 C 584.4 1275.8, 592.2 1259, 596 1251 C 602.3 1237.7, 614.7 1208.7, 616.4 1203.3 C 617.1 1201.1, 616.9 1201, 611.8 1201.1 C 608.9 1201.2, 604.2 1201.6, 601.4 1202 M 673.2 1209.6 C 672.7 1210.7, 670.6 1215.3, 668.7 1220 C 666.8 1224.7, 660.2 1240.2, 654 1254.5 C 642.9 1280.2, 630 1310.8, 630 1311.5 C 630 1311.7, 633.9 1312.1, 638.8 1312.5 C 677.8 1315.3, 701.1 1318.3, 733.9 1324.5 C 781.2 1333.5, 821.4 1344.1, 867 1359.5 C 896.5 1369.5, 915 1377, 940 1389.1 C 970.6 1404, 985.5 1412.7, 1008.1 1428.9 C 1010.1 1430.3, 1010.1 1429.7, 1009.8 1384.4 C 1009.4 1327.6, 1010.6 1332.3, 992.6 1314.5 C 973.2 1295.3, 949 1279.1, 914 1261.6 C 845.4 1227.4, 774.5 1209.7, 701.4 1208.3 C 675.6 1207.8, 674.2 1207.8, 673.2 1209.6 M 1324.5 1208.7 C 1254.3 1214.9, 1194.2 1231.6, 1134 1261.6 C 1099 1279.1, 1074.8 1295.3, 1055.4 1314.5 C 1037.4 1332.3, 1038.6 1327.6, 1038.2 1384.4 C 1037.9 1429.7, 1037.9 1430.3, 1039.9 1428.9 C 1062.5 1412.7, 1077.4 1404, 1108 1389.1 C 1148.4 1369.6, 1195.6 1352.9, 1251 1338.6 C 1307.2 1324.1, 1351.9 1316.7, 1409.3 1312.5 C 1414.1 1312.1, 1418 1311.7, 1418 1311.5 C 1418 1310.9, 1405.3 1280.7, 1394.4 1255.5 C 1388.5 1241.8, 1381.6 1225.5, 1379 1219.5 L 1374.4 1208.5 1351.5 1208.4 C 1338.8 1208.4, 1326.7 1208.5, 1324.5 1208.7';
const CIRCLE = `M ${MARK_CENTRE.x - MARK_RADIUS} ${MARK_CENTRE.y} a ${MARK_RADIUS} ${MARK_RADIUS} 0 1 0 ${2 * MARK_RADIUS} 0 a ${MARK_RADIUS} ${MARK_RADIUS} 0 1 0 -${2 * MARK_RADIUS} 0 Z`;
export const KNOCKOUT_PATH = `${CIRCLE} ${MARK_PATH}`;

/** The mark, or its knockout, `size` across in one colour of the scheme. */
export function MarkGlyph({
  knockout,
  size,
  color,
}: {
  readonly knockout: boolean;
  readonly size: number;
  readonly color: ColorToken;
}) {
  const theme = useTheme();
  return (
    <Svg width={size} height={size} viewBox={MARK_VIEW_BOX} fill={theme.color[color]} stroke="none">
      <Path d={knockout ? KNOCKOUT_PATH : MARK_PATH} fillRule="evenodd" />
    </Svg>
  );
}

// T198 (ADR 0030 D1): three icons drawn for the platform in Lucide's stroke, as the mock-up draws them
// (`IC.split`, `FI.users3` and `CARDS` in docs/design/redesign/app.js): «مساران» (`split`),
// «طلابي» (`users3`) and «اشتراكاتي» (`cards`, three cards fanned like a hand). One drawing each,
// outlined or filled. A part's role says how it fills: `f` fills; `cg` is the gap round a card,
// drawn in the surface behind; `cc` is a card, opaque so the one behind it hides; `ln` is a
// line on a card, cut out of it when filled. The registry draws the same parts with the role as
// their class (`drawnMarkup`).
//
// The owner's answer of 2026-12-13 (lane A2's Q3 (b)): the tab bar draws `user`, `search` and
// `clock` as the mock-up's filled forms (`FI` in app.js), so a filled clock keeps its hands: `cut`
// is a line cut out when filled (as `ln`), and `edge` draws a filled part's outline again over the
// cuts (the mock-up's `FIc`).
//
// R1 T198 (lane A4's open point, settled (a)): «مستحقاتي» is drawn as the mock-up's filled form draws
// it, named for the tab (`tab-dues`), with no Lucide import: `cutf` is a part cut out of the
// filled body in the surface behind, outlined otherwise, and `dot` is always filled in the colour.
export const drawnIcons = [
  'split',
  'users3',
  'cards',
  'tab-user',
  'tab-search',
  'tab-clock',
  'tab-dues',
] as const;
export type DrawnName = (typeof drawnIcons)[number];

type Role = 'f' | 'cg' | 'cc' | 'ln' | 'cut' | 'edge' | 'cutf' | 'dot';
type Part =
  | {
      readonly kind: 'path';
      readonly d: string;
      readonly role?: Role;
      /** The gap's own width, where it is not a card's (`cg`). */
      readonly gap?: number;
    }
  | {
      readonly kind: 'circle';
      readonly cx: number;
      readonly cy: number;
      readonly r: number;
      readonly role?: Role;
    }
  | {
      readonly kind: 'rect';
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
      readonly rx: number;
      readonly role?: Role;
    }
  | { readonly kind: 'g'; readonly rotate: number; readonly parts: readonly Part[] };

// The cards turn about one point under them, as a hand of cards does.
const CARDS_PIVOT = { x: 12, y: 20 } as const;
const CARD = { kind: 'rect', x: 7.25, y: 5, width: 9.5, height: 14, rx: 2 } as const;
const CARD_GAP = 4.5;
const card = (rotate: number, lines: readonly Part[] = []): Part => ({
  kind: 'g',
  rotate,
  parts: [{ ...CARD, role: 'cg' }, { ...CARD, role: 'cc' }, ...lines],
});
const FAN = 20;
/** The body of the middle one of «طلابي»'s three people. */
const STUDENT = 'M6.75 18.2v-2.05c0-1.15 2.25-2.4 5.25-2.4s5.25 1.25 5.25 2.4v2.05z';

/** The parts, then each filled one again as its edge, drawn last (the mock-up's `FIc`). */
const withEdges = (parts: readonly Part[]): readonly Part[] => [
  ...parts,
  ...parts.flatMap((part) =>
    part.kind !== 'g' && part.role === 'f' ? [{ ...part, role: 'edge' as const }] : [],
  ),
];

const drawings: Readonly<Record<DrawnName, readonly Part[]>> = {
  split: [
    { kind: 'path', d: 'M12 21v-7' },
    { kind: 'path', d: 'M12 14C12 10 8.5 8.5 4.6 4.6' },
    { kind: 'path', d: 'M12 14C12 10 15.5 8.5 19.4 4.6' },
    { kind: 'path', d: 'M4 10V4h6' },
    { kind: 'path', d: 'M20 10V4h-6' },
  ],
  // 001:T181 (design note 60), redrawn 002:T281 after the picture the owner sent: «طلابي» as three
  // outlined people, the middle one larger and in front; each side one's body runs behind it and is cut
  // by a gap along its outline. By hand in Lucide's stroke on the 24 grid, as the bar's other icons;
  // each person fills when active, and the gap stays.
  users3: [
    {
      kind: 'path',
      d: 'M0.9 18.2v-1.6C0.9 15.5 2.4 14.6 4.5 14.6S8.1 15.5 8.1 16.6v1.6z',
      role: 'f',
    },
    {
      kind: 'path',
      d: 'M15.9 18.2v-1.6C15.9 15.5 17.4 14.6 19.5 14.6S23.1 15.5 23.1 16.6v1.6z',
      role: 'f',
    },
    { kind: 'path', d: STUDENT, role: 'cg', gap: 5.2 },
    { kind: 'path', d: STUDENT, role: 'f' },
    { kind: 'circle', cx: 12, cy: 8.45, r: 2.65, role: 'f' },
    { kind: 'circle', cx: 4.5, cy: 10.25, r: 1.8, role: 'f' },
    { kind: 'circle', cx: 19.5, cy: 10.25, r: 1.8, role: 'f' },
  ],
  cards: [
    card(-FAN),
    card(0),
    card(FAN, [{ kind: 'path', d: 'M9.75 9h4.5M9.75 12.5h2.5', role: 'ln' }]),
  ],
  'tab-user': withEdges([
    { kind: 'circle', cx: 12, cy: 8, r: 4, role: 'f' },
    { kind: 'path', d: 'M4 21a8 8 0 0 1 16 0z', role: 'f' },
  ]),
  'tab-search': withEdges([
    { kind: 'circle', cx: 11, cy: 11, r: 7, role: 'f' },
    { kind: 'path', d: 'm20 20-3.5-3.5' },
    { kind: 'path', d: 'M8 10.5a3.2 3.2 0 0 1 2.8-2.9', role: 'cut' },
  ]),
  'tab-clock': withEdges([
    { kind: 'circle', cx: 12, cy: 12, r: 9, role: 'f' },
    { kind: 'path', d: 'M12 7v5l3 2', role: 'cut' },
  ]),
  'tab-dues': withEdges([
    {
      kind: 'path',
      d: 'M3 6.5A2.5 2.5 0 0 1 5.5 4H18v3h1a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
      role: 'f',
    },
    { kind: 'rect', x: 14.5, y: 11, width: 6.5, height: 5, rx: 1.5, role: 'cutf' },
    { kind: 'circle', cx: 17.6, cy: 13.5, r: 1, role: 'dot' },
  ]),
};

const classOf = (role: Role | undefined) => (role === undefined ? '' : ` class="${role}"`);

function markupOf(part: Part): string {
  switch (part.kind) {
    case 'path':
      return `<path${classOf(part.role)}${part.gap === undefined ? '' : ` stroke-width="${part.gap}"`} d="${part.d}"/>`;
    case 'circle':
      return `<circle${classOf(part.role)} cx="${part.cx}" cy="${part.cy}" r="${part.r}"/>`;
    case 'rect':
      return `<rect${classOf(part.role)} x="${part.x}" y="${part.y}" width="${part.width}" height="${part.height}" rx="${part.rx}"/>`;
    case 'g':
      return `<g transform="rotate(${part.rotate} ${CARDS_PIVOT.x} ${CARDS_PIVOT.y})">${part.parts.map(markupOf).join('')}</g>`;
  }
}

/** The registry's drawing of a drawn icon (`packages/tokens/icons.json`). */
export function drawnMarkup(name: DrawnName): string {
  return drawings[name].map(markupOf).join('');
}

interface Paint {
  readonly color: string;
  readonly knock: string;
  readonly filled: boolean;
  readonly strokeWidth: number;
}

/** A part's own fill and stroke, by its role; a plain part is a line and never fills. */
function paintOf(role: Role | undefined, paint: Paint) {
  switch (role) {
    case 'f':
      return { fill: paint.filled ? paint.color : 'none' };
    case 'cg':
      return { fill: 'none', stroke: paint.knock, strokeWidth: CARD_GAP };
    case 'cc':
      return { fill: paint.filled ? paint.color : paint.knock };
    case 'ln':
    case 'cut':
      return { fill: 'none', stroke: paint.filled ? paint.knock : paint.color };
    case 'cutf':
      return paint.filled ? { fill: paint.knock, stroke: 'none' } : { fill: 'none' };
    case 'dot':
      return { fill: paint.color, stroke: 'none' };
    default:
      return { fill: 'none' };
  }
}

function PartGlyph({ part, paint }: { readonly part: Part; readonly paint: Paint }) {
  switch (part.kind) {
    case 'path':
      return (
        <Path
          d={part.d}
          {...paintOf(part.role, paint)}
          {...(part.gap === undefined ? {} : { strokeWidth: part.gap })}
        />
      );
    case 'circle':
      return <Circle cx={part.cx} cy={part.cy} r={part.r} {...paintOf(part.role, paint)} />;
    case 'rect':
      return (
        <Rect
          x={part.x}
          y={part.y}
          width={part.width}
          height={part.height}
          rx={part.rx}
          {...paintOf(part.role, paint)}
        />
      );
    case 'g':
      return (
        <G rotation={part.rotate} originX={CARDS_PIVOT.x} originY={CARDS_PIVOT.y}>
          {part.parts.map((inner, index) => (
            <PartGlyph key={index} part={inner} paint={paint} />
          ))}
        </G>
      );
  }
}

/**
 * A drawn icon `size` across in Lucide's stroke: outlined in `color`, or filled with it; what is
 * cut out of it is drawn in `knock`, the surface behind.
 */
export function DrawnGlyph({
  name,
  size,
  strokeWidth,
  color,
  filled,
  knock,
}: {
  readonly name: DrawnName;
  readonly size: number;
  readonly strokeWidth: number;
  readonly color: ColorToken;
  readonly filled: boolean;
  readonly knock: ColorToken;
}) {
  const theme = useTheme();
  const paint: Paint = {
    color: theme.color[color],
    knock: theme.color[knock],
    filled,
    strokeWidth,
  };
  return (
    <Svg
      width={size}
      height={size}
      viewBox={VIEW_BOX}
      stroke={paint.color}
      fill={filled ? paint.color : 'none'}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {drawings[name].map((part, index) => (
        <PartGlyph key={index} part={part} paint={paint} />
      ))}
    </Svg>
  );
}
