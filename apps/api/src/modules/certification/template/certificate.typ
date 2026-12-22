// T008 of specs/005-certification (FR-606; FR-IJAZAH-2, FR-IJAZAH-11; R-401; ADR 0004 D1-D3) and
// 005:T037 (SRS DEC-141, the owner's choice of the v2 look of 2026-12-11): the Mode A certificate in
// the chosen v2 look. The frame, the vine, the corner stars, the pale pattern and the header's star
// are drawn here: no image, no package, no font but the vendored Amiri. No stamp and no QR before
// v1.1 (DEC-70; the owner's decision of 2026-12-12).
//
// THE CASE IS DATA. Everything printed comes from `case.json`, written by the job beside this file
// (`certificate-case.ts` is its shape). Every value is a string read from JSON and placed as text:
// this file never passes a value to `eval`, so a name holding Typst markup prints its characters.
// It imports no package: the worker never fetches code at compile time (ADR 0004, Consequences).
//
// THE WORDS. The Arabic certificate's are `case.words`, made by `certificate-words.ts` beside this
// file, the one source the request's text fallback reads too: the owner's approved text of 2026-12-15
// (`ejazah-tools\redesign-build\r4\lane-e\certificate-text.md`). This file holds no Arabic sentence of
// its own but the running header's. The English branch, its words here, is reached only by a row
// stored in English before T038; it alone prints the number of generations.
//
// THE CHAIN, from its origin down to the grantor. A generation of one name is a box; a generation of
// several is a row of boxes joined by a bus line (ADR 0004 D3). The first generations are centred, one
// a row; then the chain folds into a snake of columns, red arrows along it; a later generation of
// several names has a centred row of its own.
//
// THE FIT (FR-IJAZAH-11; T037). Up to 60 generations, one A4 page: the chain is measured and takes
// the largest type that holds the page, with the fewest columns that type allows. Where no type holds
// it with every generation of several names on its own row, such a generation past the top is one box
// of the snake, its names side by side. Beyond 60, or when nothing holds, the chain flows onto a
// following page under a running header, with page numbers, and the text, the signature and the dated
// line follow its end.

//
// THE PREVIEW (005:T036; FR-IJAZAH-15 as amended). `preview` true is the Teacher's request before it is
// sent: the same certificate marked «معاينة» on every page, its dated line left empty, since the issue
// alone gives the date and the number, and a blank where the student has set no certificate name.

#let case = json("case.json")
#let preview = case.at("preview", default: false)
#let ar = case.language == "ar"
#let male-student = case.studentGender == "male"
#let male-teacher = case.teacherGender == "male"
// The Arabic words, one text each; none on the English branch.
#let words = case.at("words", default: none)

// The look's colours.
#let paper = rgb("#edf6ef")
#let band = rgb("#fbfdfb")
#let ink = rgb("#1b2a21")
#let green = rgb("#1f6b43")
#let leaf = rgb("#2e8b57")
#let leaf-light = rgb("#4f9f6b")
#let pale = rgb("#d9eadf")
#let gold = rgb("#c8a144")
#let red = rgb("#b3261e")

#set document(title: if ar { "إجازة" } else { "Ijazah" })
// The line box holds the marks above and below the letters, so a measured box holds its name.
#set text(
  font: "Amiri",
  size: 12pt,
  fill: ink,
  lang: case.language,
  dir: if ar { rtl } else { ltr },
  top-edge: 1.06em,
  bottom-edge: -0.42em,
)
#set par(justify: false, leading: 0.28em, spacing: 0.4em)

// ---------------------------------------------------------------------------------------------
// The words.

#let grantor-label = if ar { words.grantorLabel } else { "The grantor" }

#let tariq-en = if case.tariq == none { "" } else { ", by the tariq of " + case.tariq }

// Labelled so the template spec reads what was placed: the name as one text, never evaluated.
#let student-name = if case.studentName == none {
  [#box(width: 45mm, height: 0.8em, stroke: (bottom: (paint: red, thickness: 0.2mm, dash: "dotted"))) <student-name-blank>]
} else {
  [#text(fill: red, weight: "bold", case.studentName)<student-name>]
}

#let body-text = if ar {
  par[#words.beforeName#student-name#words.afterName]
} else {
  let (subject-pronoun, object-pronoun, possessive) = if male-student {
    ("he", "him", "his")
  } else {
    ("she", "her", "her")
  }
  [
    #par[Praise be to God, Lord of the worlds, and peace and blessings be upon His Messenger.]
    #par[#student-name has read #case.subjectName to me in the riwaya of #case.riwaya#tariq-en, a complete and accurate reading, which #subject-pronoun completed on #case.completionDate.hijri (#case.completionDate.gregorian).]
    #par[I hereby grant #object-pronoun ijazah to recite and to teach what #subject-pronoun read to me, by the chain of transmission set out above. I counsel #object-pronoun to be mindful of God in private and in public, and to remember me in #possessive prayers.]
  ]
}

// The English closing line; the Arabic signature's lines are in `closing-block`.
#let closing = if not ar {
  let pronoun = if male-teacher { "his" } else { "her" }
  [The grantor, #text(weight: "bold", case.teacherName), has set #pronoun signature below.]
}

#let signature = if case.signatureFile == none {
  v(1.6cm)
} else {
  image(case.signatureFile, height: 1.6cm, width: 6cm, fit: "contain")
}

#let dated-line = if preview {
  none
} else if ar {
  [#words.dated#text(dir: ltr, weight: "bold", words.number)]
} else {
  [Issued on #case.issueDate.hijri (#case.issueDate.gregorian) · Certificate no. #case.certificateNumber]
}

// ---------------------------------------------------------------------------------------------
// The ornaments: drawn here, our own.

// A star of `points` tips on the circle of radius `outer`, its notches on that of `inner`.
#let star(points, outer, inner, fill: none, stroke: none) = {
  let at(index) = {
    let radius = if calc.even(index) { outer } else { inner }
    let angle = index * 180deg / points - 90deg
    (outer + radius * calc.cos(angle), outer + radius * calc.sin(angle))
  }
  box(width: outer * 2, height: outer * 2, polygon(
    fill: fill,
    stroke: stroke,
    ..range(points * 2).map(at),
  ))
}

#let centred(x, y, size, body) = place(top + left, dx: x - size / 2, dy: y - size / 2, body)

// One tile of the pale pattern: a star and its circle, and the petals along the tile's edges.
#let pattern-tile = 42mm
#let pattern = tiling(size: (pattern-tile, pattern-tile), {
  let line = 0.35mm + pale
  let half = pattern-tile / 2
  let petal(x, y, along) = {
    let bow = 4.1mm
    let length = half
    let side(way) = if along == "x" {
      curve(
        stroke: line,
        curve.move((x, y)),
        curve.cubic((x + length * 0.35, y + bow * way), (x + length * 0.65, y + bow * way), (x + length, y)),
      )
    } else {
      curve(
        stroke: line,
        curve.move((x, y)),
        curve.cubic((x + bow * way, y + length * 0.35), (x + bow * way, y + length * 0.65), (x, y + length)),
      )
    }
    place(top + left, side(1))
    place(top + left, side(-1))
  }
  for edge in (0mm, pattern-tile) {
    for start in (0mm, half) {
      petal(start, edge, "x")
      petal(edge, start, "y")
    }
  }
  centred(half, half, 25.6mm, star(12, 12.8mm, 9.2mm, stroke: line))
  centred(half, half, 11.2mm, circle(radius: 5.6mm, stroke: line))
})

// A vine of `turns` waves along `length`: the stem, a red berry on each crest, two leaves a turn.
#let vine(length, turns) = {
  let turn = length / turns
  let rise = 1.9mm
  let middle = 4mm
  box(width: length, height: middle * 2, {
    let stem = (curve.move((0mm, middle + rise)),)
    for index in range(turns) {
      let x = turn * index
      let bend = turn * 0.18
      stem.push(curve.cubic((x + bend, middle + rise), (x + turn / 2 - bend, middle - rise), (
        x + turn / 2,
        middle - rise,
      )))
      stem.push(curve.cubic((x + turn / 2 + bend, middle - rise), (x + turn - bend, middle + rise), (
        x + turn,
        middle + rise,
      )))
    }
    place(top + left, curve(stroke: 0.45mm + green, ..stem))
    for index in range(turns) {
      let crest = turn * (index + 0.5)
      let one-leaf(x, angle, fill) = place(
        top + left,
        dx: x - 1.65mm,
        dy: middle - 0.78mm,
        rotate(angle, ellipse(width: 3.3mm, height: 1.56mm, fill: fill)),
      )
      let shade = if calc.even(index) { (leaf-light, leaf) } else { (leaf, leaf-light) }
      one-leaf(crest, 35deg, shade.first())
      if index < turns - 1 { one-leaf(crest + turn / 2, -35deg, shade.last()) }
      centred(crest, middle - rise, 1.1mm, circle(radius: 0.55mm, fill: red))
    }
  })
}

#let page-width = 210mm
#let page-height = 297mm
#let frame-line = 11.4mm

// The page behind the words: the paper, its pattern, the band with its vine, the corner stars.
#let frame = {
  let inset-rect(inset, ..style) = place(
    top + left,
    dx: inset,
    dy: inset,
    rect(width: page-width - inset * 2, height: page-height - inset * 2, ..style),
  )
  place(top + left, rect(width: 100%, height: 100%, fill: paper))
  inset-rect(5.1mm, stroke: 0.8mm + green)
  inset-rect(7.4mm, stroke: 0.35mm + green, fill: band)
  inset-rect(15.4mm, stroke: 0.35mm + green, fill: paper)
  inset-rect(15.6mm, fill: pattern)
  inset-rect(16.9mm, stroke: 0.3mm + gold)
  let across = page-width - frame-line * 2
  let down = page-height - frame-line * 2
  let strip(x, y, angle, body) = place(top + left, dx: x, dy: y, rotate(angle, origin: top + left, body))
  strip(frame-line, frame-line - 4mm, 0deg, vine(across, 17))
  strip(page-width - frame-line, page-height - frame-line + 4mm, 180deg, vine(across, 17))
  strip(frame-line - 4mm, page-height - frame-line, -90deg, vine(down, 25))
  strip(page-width - frame-line + 4mm, frame-line, 90deg, vine(down, 25))
  for x in (frame-line, page-width - frame-line) {
    for y in (frame-line, page-height - frame-line) {
      centred(x, y, 11.4mm, circle(radius: 5.7mm, fill: green, stroke: 0.4mm + gold))
      centred(x, y, 9.2mm, star(8, 4.6mm, 2.1mm, fill: band))
      centred(x, y, 4.4mm, star(8, 2.2mm, 1.05mm, fill: leaf))
      centred(x, y, 1.4mm, circle(radius: 0.7mm, fill: red))
    }
  }
  [#metadata("v2") <frame>]
}

// The header's star, with the certificate's own title in it.
#let emblem = box(width: 20.4mm, height: 20.4mm, {
  let middle = 10.2mm
  centred(middle, middle, 20mm, circle(radius: 10mm, fill: green, stroke: 0.4mm + gold))
  centred(middle, middle, 17.8mm, star(8, 8.9mm, 4.4mm, fill: band, stroke: 0.2mm + gold))
  place(center + horizon, text(size: if ar { 13pt } else { 9pt }, weight: "bold", fill: green, if ar {
    words.emblem
  } else { "Ijazah" }))
})

// ---------------------------------------------------------------------------------------------
// The header: the platform and the subject at the start, the title between, the star at the end.

// A function: its words are the Arabic case's alone.
#let arabic-header() = {
  // The middle column, its gutter the clear space between the title and the platform's lines.
  let middle = 78mm
  let largest-title = 31pt
  let word(size, fill) = text(
    size: size,
    weight: "bold",
    fill: fill,
    top-edge: 0.98em,
    bottom-edge: -0.5em,
    words.title,
  )
  let (platform, ..lines) = words.platform
  grid(
    columns: (1fr, middle, 1fr),
    column-gutter: 3mm,
    align: center + horizon,
    text(fill: green, {
      text(size: 13pt, weight: "bold", platform)
      for (line, size) in lines.zip((9.5pt, 10pt)) {
        linebreak()
        text(size: size, line)
      }
    }),
    context {
      // The title on one line: a longer subject takes smaller type.
      let natural = measure(word(largest-title, green)).width
      let size = if natural > middle { largest-title * (middle / natural) * 0.98 } else { largest-title }
      v(1.6mm)
      [#metadata(measure(word(size, green)).width / 1mm) <title-width>]
      [#text(size: 11pt, fill: green, words.basmala) <basmala>]
      v(0mm, weak: true)
      // Two copies of one title, the gold one a shade behind the green.
      block({
        place(center, dx: 0.3mm, dy: 0.3mm, word(size, gold.lighten(35%)))
        [#word(size, green) <title>]
      })
      v(0.8mm, weak: true)
      block(text(size: 14pt, weight: "bold", fill: red, words.riwaya))
      if words.tariq != none {
        v(0mm, weak: true)
        block(text(size: 12pt, fill: green, words.tariq))
      }
    },
    emblem,
  )
}

#let english-header = grid(
  columns: (1fr, 1.9fr, 1fr),
  align: center + horizon,
  text(fill: green, {
    text(size: 14pt, weight: "bold", "Ijazah platform")
    linebreak()
    text(size: 12pt, case.subjectName)
  }),
  {
    text(size: 9pt, fill: green, "In the name of God, the Most Gracious, the Most Merciful")
    v(0mm, weak: true)
    let word(fill) = text(size: 36pt, weight: "bold", fill: fill, top-edge: 0.8em, bottom-edge: -0.36em, "Ijazah")
    block({
      place(dx: 0.3mm, dy: 0.3mm, word(gold.lighten(35%)))
      word(green)
    })
    v(0mm, weak: true)
    block(text(size: 14pt, weight: "bold", fill: red)[In the riwaya of #case.riwaya])
    if case.tariq != none {
      v(0mm, weak: true)
      block(text(size: 12pt, fill: green)[by the tariq of #case.tariq])
    }
  },
  emblem,
)

#let header = if ar { arabic-header() } else { english-header }

// The English chain's title; the Arabic certificate has none.
#let chain-title = if not ar {
  align(center, text(size: 12.5pt, weight: "bold", fill: green, "The chain of transmission"))
}

// The line under the chain. The count of generations is the English branch's alone.
#let chain-line = block(width: 100%, if ar {
  text(size: 11.5pt, fill: red, [#words.chainLine <chain-line>])
} else {
  [#text(size: 11pt, fill: red)[Generations in the chain: #case.generationCount]<chain-line>]
})

// ---------------------------------------------------------------------------------------------
// The chain. Every length below is computed from what `measure` answers, so each line starts and
// ends on a box. A row is (height, boxes, entries, exits, links): where an arrow lands on it and
// leaves it, and its own arrows. `x` runs along the reading direction; `mirror` turns it at drawing.

#let along = 3.4mm // the least gap between two boxes of a row, which an arrow crosses
#let arrow-line = 0.28mm + red

#let pads(size) = (x: size * 0.75, y: size * 0.16)

// A wrapped name's lines: apart where it is vocalised, so a mark under one line clears the marks over
// the next; closer where it carries none.
#let leading-of(name) = if name.contains(regex("[\u{064B}-\u{0655}\u{0670}]")) { 0.12em } else { -0.12em }

// A name's box: its width and height, and the name set to them. A name wider than `most` is set on
// more lines, and a word wider than `most` takes smaller type, so no name is ever cut or runs out.
#let name-box(name, size, most, weight: "regular") = {
  let pad = pads(size)
  let room = most - pad.x * 2
  let set-text(one-size) = text(size: one-size, weight: weight, name)
  let natural = measure(set-text(size))
  if natural.width <= room {
    return (width: natural.width + pad.x * 2, height: natural.height + pad.y * 2, body: set-text(size))
  }
  let widest = calc.max(..name.split(" ").map(word => measure(text(size: size, weight: weight, word)).width))
  let fitted = if widest > room { size * (room / widest) * 0.98 } else { size }
  let body = block(width: room, align(center, par(leading: leading-of(name), set-text(fitted))))
  (width: most, height: measure(body).height + pad.y * 2, body: body)
}

// A generation of several names as one box of the snake: the names side by side, as many lines as
// they need.
#let joined-box(names, size, most) = {
  let pad = pads(size)
  let room = most - pad.x * 2
  let widest = calc.max(..names.map(name => name.split(" ")).flatten().map(word => measure(text(size: size, word)).width))
  let fitted = if widest > room { size * (room / widest) * 0.98 } else { size }
  let body = block(width: room, align(center, par(
    leading: leading-of(names.join()),
    text(size: fitted, names.map(name => text(name)).join(text(fill: red, " • "))),
  )))
  (width: most, height: measure(body).height + pad.y * 2, body: body)
}

#let grantor-box(size, most) = {
  let pad = pads(size)
  let name = name-box(case.generations.last().join(" · "), size * 1.15, most, weight: "bold")
  let label = [#text(size: size * 0.9, fill: red, grantor-label) <grantor-label>]
  let label-size = measure(label)
  (
    width: calc.max(name.width, label-size.width + pad.x * 2),
    height: name.height + label-size.height + pad.y,
    body: align(center, stack(dir: ttb, label, name.body)),
  )
}

// A centred row: one box, or a generation's names side by side, on more lines when one is too narrow.
#let centred-rows(boxes, width, size, kind, names) = {
  let lines = ()
  let line = ()
  let used = 0mm
  for one in boxes {
    if line.len() > 0 and used + along + one.width > width {
      lines.push(line)
      line = ()
      used = 0mm
    }
    used += one.width + if line.len() > 0 { along } else { 0mm }
    line.push(one)
  }
  lines.push(line)
  for (number, line) in lines.enumerate() {
    let total = line.map(one => one.width).sum() + along * (line.len() - 1)
    let height = calc.max(..line.map(one => one.height))
    let x = (width - total) / 2
    let placed = ()
    for one in line {
      placed.push((..one, x: x, y: (height - one.height) / 2, kind: kind))
      x += one.width + along
    }
    (
      (
        height: height,
        boxes: placed,
        entries: placed.map(one => (one.x + one.width / 2, one.y)),
        exits: placed.map(one => (one.x + one.width / 2, one.y + one.height)),
        links: (),
        generations: if number == 0 { (names,) } else { () },
        // The names of one generation on a second line: a bus line joins the lines, with no arrow.
        same: number > 0,
      ),
    )
  }
}

// The generations as a snake of `columns` a row: the first in the reading direction, the next back.
#let snake-rows(generations, columns, width, size) = {
  let pitch = width / columns
  let most = pitch - along
  for (number, row) in generations.chunks(columns).enumerate() {
    let boxes = row.map(names => if names.len() == 1 { name-box(names.first(), size, most) } else {
      joined-box(names, size, most)
    })
    let height = calc.max(..boxes.map(one => one.height))
    let placed = boxes
      .enumerate()
      .map(((index, one)) => {
        let column = if calc.even(number) { index } else { columns - 1 - index }
        (..one, x: pitch * (column + 0.5) - one.width / 2, y: (height - one.height) / 2, kind: "name")
      })
    let links = range(placed.len() - 1).map(index => {
      let (from, to) = (placed.at(index), placed.at(index + 1))
      if from.x < to.x { (from.x + from.width, to.x) } else { (from.x, to.x + to.width) }
    })
    let middle(one) = one.x + one.width / 2
    (
      (
        height: height,
        boxes: placed,
        entries: ((middle(placed.first()), placed.first().y),),
        exits: ((middle(placed.last()), placed.last().y + placed.last().height),),
        links: links,
        generations: row,
        same: false,
      ),
    )
  }
}

// The chain above the grantor, in runs: the generations centred at the top, then each run of single
// names a snake and each later generation of several names its own row. `inline` keeps the latter in
// the snake.
#let chain-rows(columns, size, width, inline) = {
  let above = case.generations.slice(0, case.generations.len() - 1)
  let wide = width * 0.6
  let top = {
    let several = above.enumerate().filter(((index, names)) => index < 8 and names.len() > 1)
    let first = if several.len() > 0 { several.last().first() + 3 } else { 4 }
    calc.min(above.len(), if above.len() <= 8 { above.len() } else { first })
  }
  let rows = ()
  let alone(names, kind) = centred-rows(
    names.map(name => name-box(name, size, if names.len() == 1 { wide } else { width * 0.48 })),
    width,
    size,
    kind,
    names,
  )
  for (index, names) in above.slice(0, top).enumerate() {
    let kind = if above.len() < 3 or names.len() > 1 { "name" } else if index == 0 { "origin" } else if index == 1 { "second" } else { "name" }
    rows += alone(names, kind)
  }
  let run = ()
  for names in above.slice(top) {
    if names.len() > 1 and not inline {
      if run.len() > 0 { rows += snake-rows(run, columns, width, size) }
      run = ()
      rows += alone(names, "name")
    } else { run.push(names) }
  }
  if run.len() > 0 { rows += snake-rows(run, columns, width, size) }
  rows + centred-rows((grantor-box(size, width * 0.7),), width, size, "grantor", case.generations.last())
}

#let gap-of(size) = calc.max(1.8mm, size * 0.85)

#let chain-height(rows, size) = rows.map(row => row.height).sum() + gap-of(size) * (rows.len() - 1)

#let box-style = (
  origin: (fill: gradient.linear(rgb("#fff4f0"), rgb("#fbdcd4"), angle: 90deg), stroke: 0.3mm + gold.darken(8%), radius: 0.8mm),
  second: (fill: white, stroke: 0.3mm + gold, radius: 1.5mm),
  name: (fill: rgb("#e2f1e7"), stroke: 0.27mm + leaf, radius: 1.5mm),
  grantor: (fill: rgb("#cfe7d7"), stroke: 0.4mm + green, radius: 1.5mm),
)

// One row with the lines that lead to the next one, drawn in the gap under it.
#let draw-row(row, next, size, width) = {
  let mirror(x) = if ar { width - x } else { x }
  let gap = if next == none { 0mm } else { gap-of(size) }
  let segment(from, to) = place(top + left, line(
    start: (mirror(from.first()), from.last()),
    end: (mirror(to.first()), to.last()),
    stroke: (paint: red, thickness: 0.28mm, cap: "round"),
  ))
  let head = 0.95mm
  let point(x, y, way) = {
    let (dx, dy) = way
    // The head's tip on (x, y), its base behind it along the way it points.
    let across = head * 0.48
    place(top + left, polygon(
      fill: red,
      (x, y),
      (x - dx * head - dy * across, y - dy * head - dx * across),
      (x - dx * head + dy * across, y - dy * head + dx * across),
    ))
  }
  block(width: width, height: row.height + gap, breakable: false, spacing: 0pt, {
    for names in row.generations [#metadata(names) <generation>]
    for (from, to) in row.links {
      let y = row.height / 2
      segment((from, y), (to, y))
      point(mirror(to), y, (if mirror(to) > mirror(from) { 1 } else { -1 }, 0))
    }
    if next != none {
      let middle = row.height + gap * 0.42
      let all = (row.exits + next.entries).map(one => one.first())
      for (x, y) in row.exits { segment((x, y), (x, middle)) }
      if calc.max(..all) - calc.min(..all) > 0.01mm {
        segment((calc.min(..all), middle), (calc.max(..all), middle))
      }
      for (x, y) in next.entries {
        let end = row.height + gap + y
        segment((x, middle), (x, end))
        if not next.same { point(mirror(x), end, (0, 1)) }
      }
    }
    for one in row.boxes {
      let style = box-style.at(one.kind)
      let left-edge = if ar { width - one.x - one.width } else { one.x }
      place(top + left, dx: left-edge, dy: one.y + 0.35mm, rect(
        width: one.width,
        height: one.height,
        radius: style.radius,
        fill: green.transparentize(82%),
      ))
      place(top + left, dx: left-edge, dy: one.y, {
        [#metadata((width: one.width / 1mm, height: one.height / 1mm)) <box>]
        rect(
          width: one.width,
          height: one.height,
          inset: 0pt,
          ..style,
          align(center + horizon, one.body),
        )
      })
    }
  })
}

#let draw-chain(rows, size, width) = {
  for (index, row) in rows.enumerate() { draw-row(row, rows.at(index + 1, default: none), size, width) }
}

// ---------------------------------------------------------------------------------------------
// The page.

#let body-block(size) = block(width: 100%, {
  set text(size: size)
  set par(justify: true, leading: 0.42em, spacing: 0.55em)
  [#body-text <body>]
})

// The Arabic closing: the blessing in the middle; at the right the label, under it
// the name, under that the signature (002:T240, the owner's round 1, 17).
#let closing-block(size) = block(width: 100%, breakable: false, if ar {
  block(width: 100%, align(center, text(size: size, fill: green, [#words.blessing <blessing>])))
  v(1mm, weak: true)
  [#block(align(center, {
    [#text(size: size * 0.95, fill: green, words.grantorLabel)<closing-label>]
    v(0.4mm, weak: true)
    [#text(size: size, weight: "bold", fill: green, case.teacherName)<signed-name>]
    v(0.4mm, weak: true)
    [#signature<signature>]
  })) <closing>]
} else {
  block(text(size: size, fill: green, [#closing <closing>]))
  v(1mm, weak: true)
  pad(x: 8mm, signature)
})

// One line high with nothing in it on a preview, so the rest stands where the certificate has it.
#let dated-block = if preview { block(width: 100%, height: 11pt * 1.48) } else {
  block(width: 100%, align(center, text(size: 11pt, [#dated-line <dated-line>])))
}

#let preview-mark = {
  [#metadata("معاينة") <preview-mark>]
  place(center + horizon, rotate(-35deg, text(
    size: 110pt,
    weight: "bold",
    fill: gold.transparentize(62%),
    "معاينة",
  )))
}

#let one-page-limit = 60
// The text's type, and the least type of the chain it is worth keeping for: the chain shrinks before
// the text does, down to that type, then the text gives way.
#let tiers = ((14pt, 11pt), (13pt, 9.5pt), (12.5pt, 8pt), (11.5pt, 7pt), (11pt, 6pt), (10.5pt, 5pt))
#let largest = 13pt
#let step = 0.25pt
#let column-choices = (3, 4, 5, 6)
#let flow-fit = (columns: 3, size: 10.5pt)

// The fewest columns that hold the chain in `room` at `size`, or none.
#let columns-for(size, width, room, inline) = column-choices.find(columns => {
  chain-height(chain-rows(columns, size, width, inline), size) <= room
})

// The largest type in [least, largest] that holds the chain in `room`, by halving.
#let largest-type(least, width, room, inline) = {
  let at(index) = least + step * index
  if columns-for(least, width, room, inline) == none { return none }
  let (low, high) = (0, int(calc.round((largest - least) / step)))
  while low < high {
    let middle = calc.ceil((low + high) / 2)
    if columns-for(at(middle), width, room, inline) == none { high = middle - 1 } else { low = middle }
  }
  (size: at(low), columns: columns-for(at(low), width, room, inline))
}

#let between = 1.6mm
// The room the running header takes on a following page; the first page gives it to its own header.
#let running = 7.5mm

#let choose-fit(region) = {
  let height(body) = measure(block(width: region.width, body)).height
  let fixed = height(header) + height(chain-title) + height(chain-line) + height(dated-block) + between * 6
  for inline in (false, true) {
    for (text-size, least) in tiers {
      let room = region.height + running - fixed - height(body-block(text-size)) - height(closing-block(text-size))
      let found = largest-type(least, region.width, room, inline)
      if found != none { return (..found, text-size: text-size, inline: inline) }
    }
  }
  none
}

#let marker(mode, size, columns) = {
  [#metadata(mode) <layout>]
  [#metadata((size: size / 1pt, columns: columns)) <fit>]
}

#set page(
  paper: "a4",
  margin: (x: 20mm, top: 19.5mm + running, bottom: 19mm),
  background: frame,
  foreground: if preview { preview-mark },
  header-ascent: 0pt,
  footer-descent: 0pt,
  header: context {
    if counter(page).get().first() > 1 {
      place(top + center, dy: 19mm, text(size: 11pt, fill: green, if ar { "سند الإجازة (تابع)" } else {
        "The chain of transmission (continued)"
      }))
    }
  },
  footer: context {
    if counter(page).final().first() > 1 {
      place(top + center, dy: -5mm, text(size: 10pt, fill: green, counter(page).display("1")))
    }
  },
)

#let one-page(fit, region) = {
  marker("one-page", fit.size, fit.columns)
  place(top + start, dy: -running, block(width: region.width, height: region.height + running, {
    set block(spacing: 0pt)
    header
    v(between)
    v(if ar { 0.4fr } else { 0.6fr })
    if not ar {
      chain-title
      v(between)
    }
    draw-chain(chain-rows(fit.columns, fit.size, region.width, fit.inline), fit.size, region.width)
    v(between)
    chain-line
    v(between)
    v(1fr)
    body-block(fit.text-size)
    v(between)
    v(1fr)
    closing-block(fit.text-size)
    v(between)
    v(0.6fr)
    dated-block
  }))
}

#let flow(region) = {
  marker("flow", flow-fit.size, flow-fit.columns)
  set block(spacing: 0pt)
  v(-running)
  header
  v(between * 2)
  if not ar {
    chain-title
    v(between)
  }
  draw-chain(chain-rows(flow-fit.columns, flow-fit.size, region.width, false), flow-fit.size, region.width)
  v(between * 2)
  chain-line
  v(between * 2)
  body-block(13pt)
  v(between * 3)
  closing-block(13pt)
  v(between * 3)
  dated-block
}

#layout(region => {
  let fit = if case.generations.len() <= one-page-limit { choose-fit(region) } else { none }
  if fit != none { one-page(fit, region) } else { flow(region) }
})
