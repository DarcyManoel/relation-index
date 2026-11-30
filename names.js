// The birth name of a person, written as (née Brown) behind the name wherever people are listed or mentioned, but only when the birth name is not the family name, which is what hasDistinctBirthName of the page decides, this file is read after sources.js, the cue is a muted italic span with the class birthNameCue, in the places where only plain text can be shown it is plain text in the same words

// The words of the cue for a person, nothing when the birth name is empty or the same as the family name
function getBirthNameCueText(person) {
	let name = person ? getPreferredName(person) : null

	return name && hasDistinctBirthName(name) ? `n\u00e9e ${name.birthName}` : ``
}

// The cue as html, with the birth name escaped, nothing when there is no cue
function buildBirthNameCueHtml(person) {
	let cueText = getBirthNameCueText(person)

	return cueText == `` ? `` : `<span class="birthNameCue">(${escapeHtml(cueText)})</span>`
}

// A relative of the relations lists, the cue follows the name, a relative who is only written as text has no birth name
let originalBuildRelationEntryHtml = buildRelationEntryHtml

buildRelationEntryHtml = (ownerId, role, entry) => {
	let entryHtml = originalBuildRelationEntryHtml(ownerId, role, entry)
	let cueHtml = entry.personId == null ? `` : buildBirthNameCueHtml(persons[entry.personId])

	return cueHtml == `` ? entryHtml : entryHtml.replace(/<span class="text">[^<]*<\/span>/, (nameHtml) => `${nameHtml}${cueHtml}`)
}

// The people of the search results and of every list of choices come from findPersonMatches, a person whose text does not show the birth name yet gets it behind the name, and the text of the search results and the pickers is drawn by buildHighlightHtml, which draws a cue at the end of the text in the muted italic style and highlights only the name before it
let previousFindPersonMatches = findPersonMatches

findPersonMatches = (terms) => previousFindPersonMatches(terms).map((match) => {
	let cueText = getBirthNameCueText(persons[Number(match.id)])

	return cueText == `` || match.text.includes(`(n\u00e9e `) ? match : {
		...match,
		text : `${match.text} (${cueText})`
	}
})

let originalBuildHighlightHtml = buildHighlightHtml

buildHighlightHtml = (text, terms) => {
	let cueMatch = /^(.*?)( \(n\u00e9e [^)]*\))$/.exec(text)

	return cueMatch ? `${originalBuildHighlightHtml(cueMatch[1], terms)}<span class="birthNameCue">${escapeHtml(cueMatch[2].trim())}</span>` : originalBuildHighlightHtml(text, terms)
}

// One step of the path of the kinship dialog
buildKinshipStepHtml = (personId, description) => {
	let genderValue = getPreferredGender(persons[personId])?.value ?? `unknown`

	return `<div class="step" onclick="closeKinshipDialog(); viewPerson(${personId})"><div class="badge ${escapeHtml(genderValue)}"></div><div class="info"><div class="name">${escapeHtml(getNameLabel(persons[personId]))}${buildBirthNameCueHtml(persons[personId])}</div><div class="meta">${escapeHtml(description)}</div></div></div>`
}

// One row of the audit
buildAuditRowHtml = (item, index) => {
	let person = persons[item.personId]
	let genderValue = getPreferredGender(person)?.value ?? `unknown`
	let categoryLabel = auditCategories[getAuditCategoryIndex(item)].label

	return `<div class="row" onclick="openAuditItem(${index})"><span class="badge ${escapeHtml(genderValue)}"></span><span class="info"><span class="top"><span class="name">${escapeHtml(getNameLabel(person))}${buildBirthNameCueHtml(person)}</span><span class="tag">${escapeHtml(categoryLabel)}</span></span><span class="issue">${escapeHtml(item.description)}</span></span></div>`
}

// One person of the place connections dialog
buildPlaceConnectionHtml = (connection) => {
	let genderValue = getPreferredGender(connection.person)?.value ?? `unknown`
	let rolesText = connection.places
		.map((place) => {
			let yearsText = getPlaceYearsText(place, `\u2013`)

			return `${placeKindLabels[place.kind] ?? placeKindLabels.other}${yearsText == `` ? `` : ` \u00b7 ${yearsText}`}`
		})
		.join(`, `)

	return `<div class="row" onclick="openPlaceConnectionPerson(${connection.personId})"><span class="badge ${escapeHtml(genderValue)}"></span><span class="info"><span class="top"><span class="name">${escapeHtml(getNameLabel(connection.person))}${buildBirthNameCueHtml(connection.person)}</span></span><span class="issue">${escapeHtml(rolesText)}</span></span></div>`
}

// The names of the family timeline are plain text, so the cue there is plain text too, in the same words, on the screen and on paper
let originalGetTimelineFamilyEntries = getTimelineFamilyEntries

getTimelineFamilyEntries = (personId) => originalGetTimelineFamilyEntries(personId).map((entry) => {
	let cueText = getBirthNameCueText(persons[Number(entry.personId)])

	return cueText == `` || entry.name.includes(`(${cueText})`) ? entry : {
		...entry,
		name : `${entry.name} (${cueText})`
	}
})

// The relations dialog is drawn by functions that set the html of their lists, so the cue is added to the rows after they have drawn, the entries of the side on show get it behind the name, the heading of the sources of the selected entry gets it behind the name, and so does the chosen other parent, the picker of the other parent already goes through the search text above
let originalRenderRelationsEntries = renderRelationsEntries

renderRelationsEntries = () => {
	originalRenderRelationsEntries()

	let entries = getRelationsDraftEntries()

	document.querySelectorAll(`#relationsEntries>.entry`).forEach((rowElement, index) => {
		let entry = entries[index]

		if(entry && entry.personId != null){
			rowElement.querySelector(`.text`)?.insertAdjacentHTML(`beforeend`, buildBirthNameCueHtml(persons[entry.personId]))
		}
	})
}

let originalRenderRelationsEditor = renderRelationsEditor

renderRelationsEditor = () => {
	originalRenderRelationsEditor()

	let entry = getSelectedRelationsEntry()

	if(entry && entry.personId != null){
		document.querySelector(`#relationsVariants>.heading>span`)?.insertAdjacentHTML(`beforeend`, buildBirthNameCueHtml(persons[entry.personId]))
	}
}

let originalRenderCoParentField = renderCoParentField

renderCoParentField = () => {
	originalRenderCoParentField()

	let coParent = getSelectedCoParentChild()?.coParent

	if(coParent && coParent.personId != null){
		document.querySelector(`#relationsCoParentSelected .text`)?.insertAdjacentHTML(`beforeend`, buildBirthNameCueHtml(persons[coParent.personId]))
	}
}

// The line under a source of the relations dialog is the page's own line with what it works out, such as the dates of a marriage, drawn from the source without its note, and under it every source of the note on a line of its own, with mentions and web addresses drawn like every other source, so no source ever shares the line of the dates
let originalBuildRelationVariantExtraHtml = buildRelationVariantExtraHtml

buildRelationVariantExtraHtml = (variant) => {
	let detailHtml = originalBuildRelationVariantExtraHtml({
		...variant,
		note : null,
		links : []
	})
	let hasSources = typeof variant.note == `string` && variant.note.trim() != ``

	return `${detailHtml}${hasSources ? `<span class="extra sourceList">${buildNoteHtml(variant.note)}</span>` : ``}`
}

// A birth that was never entered is drawn like a death that is known to exist but has no date, as a question mark and not as a dash, the date is the blank date of the page, so the click still opens the birth dialog
let originalBuildDateHtml = buildDateHtml

buildDateHtml = (labelText, date, clickText) => originalBuildDateHtml(labelText, labelText == `birth` && !date ? getBlankDate() : date, clickText)

// The app has started before this file was read, so the person on screen is drawn once more with the cue
if(persons[activeHistory.at(-1)] && !isDirectoryOpen()){
	viewPerson()
}