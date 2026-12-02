// The cause of death of a person, one optional line of text kept on the person as causeOfDeath, this file is read after contacts.js and before relations.js, because it wraps startApp and applyImport, the line is typed in the dialog of the death date, shown under the death date on the profile, searched, checked by the audit when there is a cause and no death date, and printed only when the print dialog says so, a person with no cause has no property at all, so the saved data and the export are the same as before, and the line is saved with the rest of the person, so it is in the export and comes back with an import

let maxCauseOfDeathLength = 200

// One line, whatever was typed or pasted into it, with the spaces made one and cut off at the longest allowed
function cleanCauseOfDeath(text) {
	return `${text ?? ``}`
		.replace(/\s+/g, ` `)
		.trim()
		.slice(0, maxCauseOfDeathLength)
		.trim()
}

// Makes the cause of a person safe, a cause that is not text or is empty is taken away, the cleaning can be done again and changes nothing the second time, so it is done on every start and import
function sanitizeCauseOfDeath(person) {
	let causeText = typeof person.causeOfDeath == `string` ? cleanCauseOfDeath(person.causeOfDeath) : ``

	if(causeText == ``){
		delete person.causeOfDeath
	} else {
		person.causeOfDeath = causeText
	}
}

let originalApplyImportForCause = applyImport

applyImport = (data) => {
	Object.values(data.persons).forEach(sanitizeCauseOfDeath)

	originalApplyImportForCause(data)
}

let originalStartAppForCause = startApp

startApp = () => {
	Object.values(persons).forEach(sanitizeCauseOfDeath)

	originalStartAppForCause()
}

// The cause is under the death date in the header, in fine grey text, clicking it opens the dialog of the death date, where it is typed, a person with a cause and no death date still shows it, under the other dates, and the audit says what is missing
let originalBuildLifespanHtmlForCause = buildLifespanHtml

buildLifespanHtml = (person) => {
	let causeText = person.causeOfDeath ?? ``

	return `${originalBuildLifespanHtmlForCause(person)}${causeText == `` ? `` : `<span class="causeOfDeath" onclick="editDeath()" title="Cause of death">${escapeHtml(causeText)}</span>`}`
}

// The box for the cause is in the dialog of the dates, under the boxes of the date, and is only there on the death side, it is filled when the dialog opens, and what is typed is only kept when Save works, a date that is wrong keeps the dialog open and the cause as it was
let originalShowDateKindForCause = showDateKind

showDateKind = (kind) => {
	originalShowDateKindForCause(kind)

	document.getElementById(`dateCauseOfDeath`).hidden = kind == `birth`
}

let originalEditDateForCause = editDate

editDate = (kind) => {
	originalEditDateForCause(kind)

	document.getElementById(`dateCauseOfDeath`).value = persons[activeHistory.at(-1)]?.causeOfDeath ?? ``
}

let originalSaveDateForCause = saveDate

saveDate = (event) => {
	let person = persons[activeHistory.at(-1)]
	let previousCause = person?.causeOfDeath

	if(person){
		person.causeOfDeath = document.getElementById(`dateCauseOfDeath`).value

		sanitizeCauseOfDeath(person)
	}

	originalSaveDateForCause(event)

	if(person && document.getElementById(`dateDialog`).open){
		if(previousCause === undefined){
			delete person.causeOfDeath
		} else {
			person.causeOfDeath = previousCause
		}
	}
}

// A person is found by their cause of death, a word is satisfied by the name or by the cause, so a name and a cause can be typed together, and at least one word has to come from the cause, a person who is found by name already keeps the place in the list and only gets the cause that matched, only the main search box looks here
let previousFindPersonMatchesForCause = findPersonMatches

findPersonMatches = (terms) => {
	let matches = previousFindPersonMatchesForCause(terms)

	if(!isMainSearchQuery(terms) || terms.some((term) => term.startsWith(`#`))){
		return matches
	}

	let normalizedTerms = terms.map(normalizeNameText)
	let matchedIds = new Set(matches.map((match) => `${match.id}`))
	let extraMatches = []

	for(let [id, person] of Object.entries(persons)){
		if(!person.causeOfDeath){
			continue
		}

		let causeKey = normalizeNameText(person.causeOfDeath)

		if(!normalizedTerms.some((term) => causeKey.includes(term))){
			continue
		}

		if(matchedIds.has(id)){
			matches.find((match) => `${match.id}` == id).matchedCause = person.causeOfDeath

			continue
		}

		let preferredName = getPreferredName(person)
		let nameKeys = [preferredName, ...(person.names?.variants ?? [])].map((name) => normalizeNameText(formatNameSearchText(name)))

		if(!normalizedTerms.every((term) => causeKey.includes(term) || nameKeys.some((nameKey) => nameKey.includes(term)))){
			continue
		}

		extraMatches.push({
			id : id,
			text : formatNameTextWithBirth(preferredName),
			isPreferred : true,
			label : getNameLabel(person),
			matchedTags : [],
			matchedCause : person.causeOfDeath
		})
	}

	return [...matches, ...extraMatches].sort((firstMatch, secondMatch) => firstMatch.text.localeCompare(secondMatch.text))
}

// The cause that matched is a line of its own at the bottom of the result, in the muted small style, with the typed words marked, a result that did not match by its cause is drawn exactly as before
let previousBuildSearchResultHtmlForCause = buildSearchResultHtml

buildSearchResultHtml = (match, terms) => {
	let resultHtml = previousBuildSearchResultHtmlForCause(match, terms)

	if(!match.matchedCause){
		return resultHtml
	}

	return resultHtml.replace(/<\/div>$/, () => `<div class="causeMatch">Cause of death: ${buildHighlightHtml(match.matchedCause, terms)}</div></div>`)
}

// Everybody who has a cause of death and no death date at all, the audit lists them next to the other missing dates, clicking the row opens the person, to fill in the date or to look at the cause again
function getAuditCauseWithoutDeathItems() {
	return Object.entries(persons)
		.filter(([personId, person]) => person.causeOfDeath && getPreferredDate(person, `death`) == null)
		.map(([personId, person]) => buildAuditItem(personId, `causeWithoutDeath`, `A cause of death is recorded (${person.causeOfDeath}), but there is no death date.`))
}

auditCategories.splice(2, 0, {
	key : `causeWithoutDeath`,
	label : `Cause without death date`
})

let originalScanDatabaseAuditForCause = scanDatabaseAudit

scanDatabaseAudit = () => [...originalScanDatabaseAuditForCause(), ...getAuditCauseWithoutDeathItems()]
	.sort((firstItem, secondItem) => getAuditCategoryIndex(firstItem) - getAuditCategoryIndex(secondItem) || getNameLabel(persons[firstItem.personId]).localeCompare(getNameLabel(persons[secondItem.personId])))
