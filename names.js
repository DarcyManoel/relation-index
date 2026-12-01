// The birth name and the years of a person, written as (née Brown) and as 1842–1910 behind the name wherever people are listed or mentioned, the years are muted, in the same style as the birth name, and are written 1842\u20131910, with the side that is not known left empty, and nothing when neither is known, so two people with the same name can be told apart, they are only there in lists that can be clicked and in pickers, not in the timeline, which has the years in its bars, and not in the directory, which has its own line of years, but only when the birth name is not the family name, which is what hasDistinctBirthName of the page decides, this file is read after sources.js, the cue is a muted italic span with the class birthNameCue, in the places where only plain text can be shown it is plain text in the same words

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

// The years of a person for the cue, always the birth year and the death year with a dash between them, as 1842\u20131910, and the side that is not known is left empty, 1954\u2013 when only the birth year is known and \u20131899 when only the death year is known, and nothing at all when neither year is known
function getLifespanCueText(person) {
	let birthYear = person ? getPreferredDate(person, `birth`)?.year : null
	let deathYear = person ? getPreferredDate(person, `death`)?.year : null

	return birthYear == null && deathYear == null ? `` : `${birthYear ?? ``}\u2013${deathYear ?? ``}`
}

// The years as html, a muted span, nothing when there are no years
function buildLifespanCueHtml(person) {
	let lifespanText = getLifespanCueText(person)

	return lifespanText == `` ? `` : `<span class="lifespanCue">${escapeHtml(lifespanText)}</span>`
}

// Everything that follows a name in a list of people, the birth name and then the years
function buildPersonCueHtml(person) {
	return `${buildBirthNameCueHtml(person)}${buildLifespanCueHtml(person)}`
}

// In text that is drawn by buildHighlightHtml the years follow the name and the birth name after this separator, the form of the years is fixed, so the text can be taken apart again
let lifespanTextSeparator = ` \u00b7 `

// A relative of the relations lists, the cue follows the name, a relative who is only written as text has no birth name
let originalBuildRelationEntryHtml = buildRelationEntryHtml

buildRelationEntryHtml = (ownerId, role, entry) => {
	let entryHtml = originalBuildRelationEntryHtml(ownerId, role, entry)
	let cueHtml = entry.personId == null ? `` : buildPersonCueHtml(persons[entry.personId])

	return cueHtml == `` ? entryHtml : entryHtml.replace(/<span class="text">[^<]*<\/span>/, (nameHtml) => `${nameHtml}${cueHtml}`)
}

// The people of the search results and of every list of choices come from findPersonMatches, a person whose text does not show the birth name yet gets it behind the name, and then the years, and the text of the search results and the pickers is drawn by buildHighlightHtml, which draws the birth name and the years at the end of the text in the muted style and highlights only the name before them
let previousFindPersonMatches = findPersonMatches

findPersonMatches = (terms) => previousFindPersonMatches(terms).map((match) => {
	let person = persons[Number(match.id)]
	let cueText = getBirthNameCueText(person)
	let lifespanText = getLifespanCueText(person)
	let text = match.text

	if(cueText != `` && !text.includes(`(n\u00e9e `)){
		text = `${text} (${cueText})`
	}

	if(lifespanText != `` && !text.includes(lifespanTextSeparator)){
		text = `${text}${lifespanTextSeparator}${lifespanText}`
	}

	return text == match.text ? match : {
		...match,
		text : text
	}
})

let originalBuildHighlightHtml = buildHighlightHtml

buildHighlightHtml = (text, terms) => {
	let cueMatch = /^(.*?)( \(n\u00e9e [^)]*\))?( \u00b7 (?:\d{1,4}\u2013\d{0,4}|\u2013\d{1,4}))?$/.exec(text)

	if(!cueMatch || (!cueMatch[2] && !cueMatch[3])){
		return originalBuildHighlightHtml(text, terms)
	}

	return `${originalBuildHighlightHtml(cueMatch[1], terms)}${cueMatch[2] ? `<span class="birthNameCue">${escapeHtml(cueMatch[2].trim())}</span>` : ``}${cueMatch[3] ? `<span class="lifespanCue">${escapeHtml(cueMatch[3].slice(lifespanTextSeparator.length))}</span>` : ``}`
}

// One step of the path of the kinship dialog
buildKinshipStepHtml = (personId, description) => {
	let genderValue = getPreferredGender(persons[personId])?.value ?? `unknown`

	return `<div class="step" onclick="closeKinshipDialog(); viewPerson(${personId})"><div class="badge ${escapeHtml(genderValue)}"></div><div class="info"><div class="name">${escapeHtml(getNameLabel(persons[personId]))}${buildPersonCueHtml(persons[personId])}</div><div class="meta">${escapeHtml(description)}</div></div></div>`
}

// One row of the audit
buildAuditRowHtml = (item, index) => {
	let person = persons[item.personId]
	let genderValue = getPreferredGender(person)?.value ?? `unknown`
	let categoryLabel = auditCategories[getAuditCategoryIndex(item)].label

	return `<div class="row" onclick="openAuditItem(${index})"><span class="badge ${escapeHtml(genderValue)}"></span><span class="info"><span class="top"><span class="name">${escapeHtml(getNameLabel(person))}${buildPersonCueHtml(person)}</span><span class="tag">${escapeHtml(categoryLabel)}</span></span><span class="issue">${escapeHtml(item.description)}</span></span></div>`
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

	return `<div class="row" onclick="openPlaceConnectionPerson(${connection.personId})"><span class="badge ${escapeHtml(genderValue)}"></span><span class="info"><span class="top"><span class="name">${escapeHtml(getNameLabel(connection.person))}${buildPersonCueHtml(connection.person)}</span></span><span class="issue">${escapeHtml(rolesText)}</span></span></div>`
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
			rowElement.querySelector(`.text`)?.insertAdjacentHTML(`beforeend`, buildPersonCueHtml(persons[entry.personId]))
		}
	})
}

let originalRenderRelationsEditor = renderRelationsEditor

renderRelationsEditor = () => {
	originalRenderRelationsEditor()

	let entry = getSelectedRelationsEntry()

	if(entry && entry.personId != null){
		document.querySelector(`#relationsVariants>.heading>span`)?.insertAdjacentHTML(`beforeend`, buildPersonCueHtml(persons[entry.personId]))
	}
}

let originalRenderCoParentField = renderCoParentField

renderCoParentField = () => {
	originalRenderCoParentField()

	let coParent = getSelectedCoParentChild()?.coParent

	if(coParent && coParent.personId != null){
		document.querySelector(`#relationsCoParentSelected .text`)?.insertAdjacentHTML(`beforeend`, buildPersonCueHtml(persons[coParent.personId]))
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

// The person chosen in the dialog that adds a relation, and the other parent chosen there, get their years too, the cue is added after the dialog has drawn the chosen person, a person who is new or only text has none
let originalRenderAddRelationTarget = renderAddRelationTarget

renderAddRelationTarget = () => {
	originalRenderAddRelationTarget()

	let target = addRelationDraft.target

	if(target && target.personId !== undefined && persons[target.personId]){
		document.querySelector(`#addRelationSelected .text`)?.insertAdjacentHTML(`beforeend`, buildPersonCueHtml(persons[target.personId]))
	}
}

let originalRenderAddCoParent = renderAddCoParent

renderAddCoParent = () => {
	originalRenderAddCoParent()

	let coParent = addRelationDraft.coParent

	if(coParent && coParent.personId !== undefined && persons[coParent.personId]){
		document.querySelector(`#addCoParentSelected .text`)?.insertAdjacentHTML(`beforeend`, buildPersonCueHtml(persons[coParent.personId]))
	}
}

// A cross-reference under a birth name in the directory gets the line of years of the directory, in the style of the rows of the people, the rows of the people already have it
let originalBuildDirectoryReferenceHtml = buildDirectoryReferenceHtml

buildDirectoryReferenceHtml = (entry) => originalBuildDirectoryReferenceHtml(entry).replace(/<\/span><\/span><\/div>$/, () => `</span><span class="lifespan">${escapeHtml(getDirectoryLifespanText(entry.person))}</span></span></div>`)

// The app has started before this file was read, so the person on screen is drawn once more with the cue
if(persons[activeHistory.at(-1)] && !isDirectoryOpen()){
	viewPerson()
}