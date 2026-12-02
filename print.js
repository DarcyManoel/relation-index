// The printable dossier of the person on screen, this file is read after tags.js because the dossier uses its tag pills and its note helpers, nothing in it runs until a key or a button asks for it, the dossier is built into #printDossier, which is hidden on screen and is the only thing that is shown on paper, it is filled when the options dialog is confirmed and when the browser is about to print on its own, and it is emptied again when the printing is over, so the page never carries a second copy of the profile

// The web addresses of the dossier in the order they are first met, each one once, the number of an address is its place in this list, it is made again for every dossier
let printSourceNumbers = new Map()

// The web address of a note is found in the same way as in the note of the header, the token of a mention is read with it
let printNotePattern = /@\[(\d+)(?:\|([^\]]*))?\]|https?:\/\/[^\s<>"']+/gi

function registerPrintSource(link) {
	if(!printSourceNumbers.has(link)){
		printSourceNumbers.set(link, printSourceNumbers.size + 1)
	}

	return printSourceNumbers.get(link)
}

// A note for paper, a mention is the name of the person as it is now, or the last known name when the person was deleted, a web address is the host name with its number when the appendix is on, and the whole address when it is off, everything else is escaped text with its line breaks kept by the stylesheet
function buildPrintNoteHtml(noteText, options) {
	let sourceTexts = noteText.split(/\r?\n---\r?\n/)

	if(sourceTexts.length == 1){
		return buildPrintSingleNoteHtml(noteText, options)
	}

	return sourceTexts
		.filter((sourceText) => sourceText.trim() != ``)
		.map((sourceText) => `<div class="sourceItem">${buildPrintSingleNoteHtml(sourceText, options)}</div>`)
		.join(``)
}

// One source, or a whole note, for paper
function buildPrintSingleNoteHtml(noteText, options) {
	let html = ``
	let position = 0

	for(let match of noteText.matchAll(printNotePattern)){
		html += escapeHtml(noteText.slice(position, match.index))
		position = match.index + match[0].length

		if(match[1] !== undefined){
			let mentionedPerson = persons[Number(match[1])]

			html += `${escapeHtml(mentionedPerson ? formatMentionName(mentionedPerson) : match[2] || `Unknown person`)}${buildBirthNameCueHtml(mentionedPerson)}`
		} else {
			let url = trimNoteUrl(match[0])

			position = match.index + url.length
			html += options.includeAppendix ? `${escapeHtml(getLinkLabel(url))}<sup class="reference">[${registerPrintSource(url)}]</sup>` : `<span class="url">${escapeHtml(url)}</span>`
		}
	}

	return `${html}${escapeHtml(noteText.slice(position))}`
}

// The dates under the name, the birth, the death when there is one, and the age, which is the age at death or the age today, a range such as 70-71 stays a range, and an age that makes no sense is left out
function buildPrintLifespanHtml(person) {
	let birth = getPreferredDate(person, `birth`)
	let death = getPreferredDate(person, `death`)
	let hasDeath = death != null || person.isDeceased == true
	let ageText = birth ? getAgeText(birth, hasDeath ? death : getToday()) : ``
	let parts = []

	if(birth){
		parts.push(`<span><b>b.</b> ${escapeHtml(formatDateText(birth))}</span>`)
	}

	if(hasDeath){
		let deathText = death ? formatDateText(death) : ``

		parts.push(`<span><b>d.</b> ${deathText == `` ? `date unknown` : escapeHtml(deathText)}</span>`)
	}

	if(ageText != `` && ageText != `\u26a0`){
		parts.push(`<span class="age">${hasDeath ? `aged` : `age`} ${escapeHtml(ageText)}</span>`)
	}

	return parts.join(``)
}

// The contact information under the tags of the header, only when it was chosen in the dialog, which starts with it off because it holds private numbers and addresses, the entries in use come first and the past ones after them, marked as past, each as a line with the type and the label on the left and the value on the right, as plain text, a web address is not numbered because it is not a source
function buildPrintContactsHtml(person, options) {
	if(!options.includeContacts){
		return ``
	}

	let contacts = [...getContactEntries(person, false), ...getContactEntries(person, true)]

	if(contacts.length == 0){
		return ``
	}

	let rowsHtml = contacts
		.map((contact) => {
			let labelText = [contactTypeLabels[contact.type], contact.label ?? ``, contact.isPast ? `past` : ``].filter((textPart) => textPart != ``).join(` \u00b7 `)

			return `<span class="contactLabel${contact.isPast ? ` past` : ``}">${escapeHtml(labelText)}</span><span class="contactValue${contact.isPast ? ` past` : ``}">${escapeHtml(contact.value)}</span>`
		})
		.join(``)

	return `<div class="contacts"><div class="contactHeading">Contact information</div>${rowsHtml}</div>`
}

function buildPrintHeaderHtml(person, options) {
	let tagsHtml = options.includeTags ? (person.tags ?? []).map((tagText) => buildTagPillHtml(tagText)).join(``) : ``

	return `<header class="dossierHeader"><div class="silhouette ${escapeHtml(getPreferredGender(person)?.value ?? `unknown`)}"></div><div class="identity"><div class="name">${buildNameHtml(getPreferredName(person))}</div><div class="dates">${buildPrintLifespanHtml(person)}</div>${options.includeCauseOfDeath && person.causeOfDeath ? `<div class="causeOfDeath">Cause of death: ${escapeHtml(person.causeOfDeath)}</div>` : ``}${tagsHtml == `` ? `` : `<div class="tags">${tagsHtml}</div>`}${buildPrintContactsHtml(person, options)}</div></header>`
}

function buildPrintBiographyHtml(person, options) {
	if(!options.includeBiography || !person.note){
		return ``
	}

	return `<section class="biography"><h2>Biography</h2><div class="note">${buildPrintNoteHtml(person.note, options)}</div></section>`
}

// The years of a relative as short as they can be, the two years of a life, b. for a living person, and d. when only the death is known
function getPrintLifespanText(relative) {
	let birthYear = getPreferredDate(relative, `birth`)?.year ?? null
	let death = getDeathDate(relative)
	let deathYear = death?.year ?? null

	if(birthYear != null && deathYear != null){
		return `${birthYear}\u2013${deathYear}`
	}

	if(birthYear != null){
		return death ? `${birthYear}\u2013?` : `b. ${birthYear}`
	}

	return deathYear != null ? `d. ${deathYear}` : ``
}

// The kind of link, and for a partner the union and the separation as they are on the profile, married with its year, a partner since a year, and separated with the years of the link
function getPrintRelationDetailText(role, variant) {
	let subtypeText = variant.subtype == `unknown` ? `` : relationSubtypeLabels[variant.subtype] ?? ``
	let startText = variant.date?.year != null ? formatDateText(variant.date) : ``
	let endText = variant.subtype == `separated` && variant.endDate?.year != null ? formatDateText(variant.endDate) : ``
	let rangeText = ``

	if(role == `partners`){
		rangeText = variant.subtype == `separated` ? [startText, endText].filter((text) => text != ``).join(` \u2013 `) : startText == `` ? `` : variant.subtype == `partner` ? `since ${startText}` : startText
	}

	return [subtypeText, rangeText, variant.isAutoInferred ? `inferred` : ``].filter((text) => text != ``).join(` \u00b7 `)
}

function buildPrintRelationItemHtml(item, role, options) {
	let lifespanText = item.relative ? getPrintLifespanText(item.relative) : ``
	let detailText = getPrintRelationDetailText(role, item.variant)
	let noteHtml = options.includeAppendix && item.variant.note ? `<div class="itemNote">${buildPrintNoteHtml(item.variant.note, options)}</div>` : ``

	return `<div class="item"><div class="line"><span class="label">${escapeHtml(getRelationEntryLabel(item.entry))}${item.relative ? buildBirthNameCueHtml(item.relative) : ``}</span>${lifespanText == `` ? `` : `<span class="years">${escapeHtml(lifespanText)}</span>`}${detailText == `` ? `` : `<span class="detail">${escapeHtml(detailText)}</span>`}</div>${noteHtml}</div>`
}

// Parents, siblings, partners and children, each list from the oldest to the youngest by birth year, partners by the year of the union first, a relative with no year goes last, and a list with nobody in it is left out
function buildPrintRelationsHtml(person, options) {
	if(!options.includeRelations){
		return ``
	}

	let groupsHtml = relationRoles
		.map((role) => {
			let items = (person.relations?.[role] ?? [])
				.map((entry) => ({
					entry : entry,
					relative : entry.personId == null ? null : persons[Number(entry.personId)],
					variant : isRenderableRelationEntry(entry) ? getPreferredRelationVariant(entry) : null
				}))
				.filter((item) => item.variant)
				.map((item) => ({
					...item,
					sortYear : (role == `partners` ? item.variant.date?.year : null) ?? (item.relative ? getPreferredDate(item.relative, `birth`)?.year : null) ?? 10000
				}))
				.sort((firstItem, secondItem) => firstItem.sortYear - secondItem.sortYear)

			return items.length == 0 ? `` : `<div class="group"><h3>${escapeHtml(relationRoleLabels[role])}</h3>${items.map((item) => buildPrintRelationItemHtml(item, role, options)).join(``)}</div>`
		})
		.join(``)

	return groupsHtml == `` ? `` : `<section class="relations"><h2>Relations</h2>${groupsHtml}</section>`
}

// The places in the order of a life, Born, Lived, Died, Buried and Other, with the years and the note
function buildPrintPlacesHtml(person, options) {
	if(!options.includePlaces || (person.places ?? []).length == 0){
		return ``
	}

	let itemsHtml = person.places
		.map((place, storedIndex) => ({
			place : place,
			storedIndex : storedIndex
		}))
		.sort(comparePlacesByLifeStage)
		.map((entry) => {
			let yearsText = getPlaceYearsText(entry.place, ` \u2013 `)
			let noteHtml = options.includeAppendix && entry.place.note ? `<div class="itemNote">${buildPrintNoteHtml(entry.place.note, options)}</div>` : ``

			return `<div class="item"><div class="line"><span class="kind">${escapeHtml(placeKindLabels[entry.place.kind] ?? placeKindLabels.other)}</span><span class="label">${escapeHtml(entry.place.name)}</span>${yearsText == `` ? `` : `<span class="years">${escapeHtml(yearsText)}</span>`}</div>${noteHtml}</div>`
		})
		.join(``)

	return `<section class="places"><h2>Places</h2>${itemsHtml}</section>`
}

// The life events as the island lists them, oldest first, with the filter that was chosen in the dialog, a star is a significant event and a dot is a minor one, the note and the links of a custom event are the ones of the event, and the notes of places are in the places list so they are not printed twice
function buildPrintLifeEventsHtml(person, personId, options) {
	if(!options.includeLifeEvents){
		return ``
	}

	let allEvents = getTimelineEvents(personId)
	let events = allEvents.filter((event) => options.lifeEventsFilter == `all` || event.isSignificant)

	if(events.length == 0){
		return ``
	}

	let itemsHtml = events
		.map((event) => {
			let customEvent = event.customEventId && event.key.endsWith(`:start`) ? (person.customEvents ?? []).find((candidateEvent) => candidateEvent.id == event.customEventId) : null
			let noteHtml = options.includeAppendix && customEvent?.note ? `<div class="itemNote">${buildPrintNoteHtml(customEvent.note, options)}</div>` : ``

			return `<div class="item event${event.isSignificant ? ` significant` : ``}"><span class="marker">${event.isSignificant ? `\u2605` : `\u2022`}</span><span class="when">${escapeHtml(event.whenText)}</span><div class="description">${escapeHtml(event.description)}${noteHtml}</div></div>`
		})
		.join(``)

	return `<section class="lifeEvents"><h2>Life events${options.lifeEventsFilter == `all` ? `` : ` <span class="filter">significant</span>`}</h2>${options.includeLifeEventsScrubber ? buildPrintScrubberHtml(personId, allEvents, events) : ``}${itemsHtml}</section>`
}

// The line of time of the life events for paper, the lifespan as a bar with the first and last year under its ends, and a mark for each dated event that is listed, a star for a significant event and a small dot for a minor one, the line always reaches over every event, so choosing between the significant events and all of them never moves a mark, and an event of the family is lighter than an event of the person
function buildPrintScrubberHtml(personId, allEvents, visibleEvents) {
	let entry = getTimelineEntry(personId, true)
	let datedTimes = allEvents.filter((event) => event.isDated).map((event) => event.sortTime)

	if(datedTimes.length == 0 && !entry){
		return ``
	}

	let minTime = Math.min(...datedTimes, ...(entry ? [entry.startTime] : []))
	let maxTime = Math.max(...datedTimes, ...(entry ? [entry.endTime] : []))

	if(maxTime <= minTime){
		maxTime = minTime + 1
	}

	let layout = entry ? getTimelineRowLayout(entry, minTime, maxTime) : null
	let barHtml = entry ? `<div class="bar ${escapeHtml(entry.genderValue)}${entry.isLiving ? ` living` : ``}" style="left: ${layout.leftPercent}%; width: ${layout.widthPercent}%;"></div>` : ``
	let marksHtml = visibleEvents
		.filter((event) => event.isDated)
		.map((event) => `<span class="mark${event.isSignificant ? ` star` : ` minor`}${event.isOwn ? ` own` : ``}" style="left: ${roundTimelinePercent(Math.min(Math.max(((event.sortTime - minTime) / (maxTime - minTime)) * 100, 0), 100))}%;">${event.isSignificant ? `\u2605` : ``}</span>`)
		.join(``)

	return `<div class="scrubber"><div class="track">${barHtml}${marksHtml}</div><div class="ends"><span>${Math.floor(minTime)}</span><span>${Math.floor(maxTime)}</span></div></div>`
}

// The family timeline for paper, one row for the person and each relative who has known dates, the chart on the left with the years across the top and a faint line for each, the names on the right, and the years of the life beside each bar, on the side of the bar that has room, the person of the dossier is drawn darker, each row stays whole on a page
function buildPrintFamilyTimelineHtml(personId, options) {
	if(!options.includeFamilyTimeline){
		return ``
	}

	let entries = getTimelineFamilyEntries(personId)

	if(entries.length < 1){
		return ``
	}

	let minTime = Math.min(...entries.map((entry) => Math.min(entry.startTime, entry.endTime)))
	let maxTime = Math.max(...entries.map((entry) => Math.max(entry.startTime, entry.endTime)))

	if(maxTime <= minTime){
		maxTime = minTime + 1
	}

	let gridYears = getTimelineGridYears(minTime, maxTime)
	let getYearPercent = (year) => roundTimelinePercent(((year - minTime) / (maxTime - minTime)) * 100)
	let gridHtml = gridYears.map((gridYear) => `<div class="gridline" style="left: ${getYearPercent(gridYear)}%;"></div>`).join(``)
	let axisHtml = `<div class="row axis"><div class="chart">${gridYears.map((gridYear) => `<span class="yearLabel" style="left: ${getYearPercent(gridYear)}%;">${gridYear}</span>`).join(``)}</div><div class="person"></div></div>`
	let rowsHtml = entries
		.map((entry) => {
			let layout = getTimelineRowLayout(entry, minTime, maxTime)
			let yearsText = entry.isLiving ? `b. ${entry.birth.year}` : `${entry.birth.year} \u2013 ${entry.death?.year ?? `?`}`
			let barEndPercent = layout.leftPercent + layout.widthPercent
			let labelPercent = yearsText.length * 1.6 + 2
			let yearsStyle = ``
			let yearsClass = ``

			// The label goes after the bar when there is room there, before it when there is room there, and when the bar is close to both edges it goes inside the start of the bar on a white backing, so a label is never outside the chart
			if(barEndPercent + labelPercent <= 100){
				yearsStyle = `left: calc(${roundTimelinePercent(barEndPercent)}% + 1.5mm);`
			} else if(layout.leftPercent >= labelPercent){
				yearsStyle = `right: calc(${roundTimelinePercent(100 - layout.leftPercent)}% + 1.5mm);`
			} else {
				yearsStyle = `left: calc(${layout.leftPercent}% + 1mm);`
				yearsClass = ` inside`
			}

			return `<div class="row${entry.isActive ? ` active` : ``}"><div class="chart">${gridHtml}<div class="bar ${escapeHtml(entry.genderValue)}${entry.isLiving ? ` living` : ``}${entry.isActive ? ` active` : ``}" style="left: ${layout.leftPercent}%; width: ${layout.widthPercent}%;"></div><span class="years${yearsClass}" style="${yearsStyle}">${escapeHtml(yearsText)}</span></div><div class="person">${escapeHtml(entry.name)}</div></div>`
		})
		.join(``)

	return `<section class="familyTimeline"><h2>Family timeline</h2>${axisHtml}${rowsHtml}</section>`
}

// Every address that was met while the other sections were built, as a numbered list, the dossier is built in order so the numbers run down the page
function buildPrintAppendixHtml(options) {
	if(!options.includeAppendix || printSourceNumbers.size == 0){
		return ``
	}

	return `<section class="sources"><h2>Sources &amp; links</h2>${[...printSourceNumbers.entries()].map(([link, number]) => `<div class="source"><span class="number">[${number}]</span><span class="address">${escapeHtml(link)}</span></div>`).join(``)}</section>`
}

// The whole dossier, the sections in the order of the page, the addresses are numbered in the order in which the notes and sources that hold them are built, and the appendix is built last
function buildPrintDossierHtml(personId, options) {
	let person = persons[personId]

	printSourceNumbers = new Map()

	let headerHtml = buildPrintHeaderHtml(person, options)
	let biographyHtml = buildPrintBiographyHtml(person, options)
	let relationsHtml = `${buildPrintRelationsHtml(person, options)}${buildPrintFamilyTimelineHtml(personId, options)}`
	let placesHtml = buildPrintPlacesHtml(person, options)
	let lifeEventsHtml = buildPrintLifeEventsHtml(person, personId, options)
	let appendixHtml = buildPrintAppendixHtml(options)

	return `${headerHtml}${biographyHtml}${relationsHtml}${placesHtml}${lifeEventsHtml}${appendixHtml}<footer class="stamp">Relation Index \u00b7 Printed ${escapeHtml(formatDateText(getToday()))}</footer>`
}

// What the dialog starts with follows the screen, a section that the person has nothing for starts off, the life events filter is the one of the island, and the dialog is only for a person who is on screen
function getDefaultPrintOptions(person) {
	return {
		includeBiography : Boolean(person.note),
		includeTags : (person.tags ?? []).length > 0,
		includeCauseOfDeath : (person.causeOfDeath ?? ``) != ``,
		includeContacts : false,
		includeRelations : true,
		includeFamilyTimeline : true,
		includePlaces : true,
		includeLifeEvents : true,
		includeLifeEventsScrubber : true,
		lifeEventsFilter : lifeEventsShowAll ? `all` : `significant`,
		includeAppendix : true
	}
}

function readPrintOptions() {
	return {
		includeBiography : document.getElementById(`printBiography`).checked,
		includeTags : document.getElementById(`printTags`).checked,
		includeCauseOfDeath : document.getElementById(`printCauseOfDeath`).checked,
		includeContacts : document.getElementById(`printContacts`).checked,
		includeRelations : document.getElementById(`printRelations`).checked,
		includeFamilyTimeline : document.getElementById(`printFamilyTimeline`).checked,
		includePlaces : document.getElementById(`printPlaces`).checked,
		includeLifeEvents : document.getElementById(`printLifeEvents`).checked,
		includeLifeEventsScrubber : document.getElementById(`printLifeEventsScrubber`).checked && document.getElementById(`printLifeEvents`).checked,
		lifeEventsFilter : document.getElementById(`printLifeEventsFilter`).value,
		includeAppendix : document.getElementById(`printAppendix`).checked
	}
}

// The filter only matters while the life events are on
function updatePrintDialog() {
	let isLifeEventsChecked = document.getElementById(`printLifeEvents`).checked
	let scrubberElement = document.getElementById(`printLifeEventsScrubber`)
	let isScrubberDisabled = scrubberElement.dataset.isAvailable != `true` || !isLifeEventsChecked

	document.getElementById(`printLifeEventsFilter`).disabled = !isLifeEventsChecked

	scrubberElement.disabled = isScrubberDisabled
	scrubberElement.parentElement.classList.toggle(`unavailable`, isScrubberDisabled)
}

// Opens the options for the person on screen, the answer is false when there is nobody to print, so the caller can leave the key to the browser
function openPrintDialog() {
	let person = persons[activeHistory.at(-1)]

	if(!person || isDirectoryOpen()){
		return false
	}

	let defaultOptions = getDefaultPrintOptions(person)

	document.getElementById(`printTitle`).textContent = `Print ${getNameLabel(person)}`

	for(let [elementId, isChecked, isAvailable] of [
		[`printBiography`, defaultOptions.includeBiography, Boolean(person.note)],
		[`printTags`, defaultOptions.includeTags, (person.tags ?? []).length > 0],
		[`printCauseOfDeath`, defaultOptions.includeCauseOfDeath, (person.causeOfDeath ?? ``) != ``],
		[`printContacts`, defaultOptions.includeContacts, getContactEntries(person, false).length + getContactEntries(person, true).length > 0],
		[`printRelations`, true, true],
		[`printFamilyTimeline`, true, getTimelineFamilyEntries(activeHistory.at(-1)).length > 0],
		[`printPlaces`, true, true],
		[`printLifeEvents`, true, true],
		[`printLifeEventsScrubber`, true, getTimelineEvents(activeHistory.at(-1)).some((event) => event.isDated) || getTimelineEntry(activeHistory.at(-1), true) != null],
		[`printAppendix`, true, true]
	]){
		let checkboxElement = document.getElementById(elementId)

		checkboxElement.dataset.isAvailable = `${isAvailable}`
		checkboxElement.checked = isChecked && isAvailable
		checkboxElement.disabled = !isAvailable
		checkboxElement.parentElement.classList.toggle(`unavailable`, !isAvailable)
	}

	document.getElementById(`printLifeEventsFilter`).value = defaultOptions.lifeEventsFilter

	updatePrintDialog()

	document.getElementById(`printDialog`).showModal()

	return true
}

function closePrintDialog() {
	document.getElementById(`printDialog`).close()
}

// Fills #printDossier, the class on the body is what makes the stylesheet hide the rest of the page for the printer, a page with nobody on screen is left alone
function renderPrintDossier(options) {
	let personId = activeHistory.at(-1)

	if(!persons[personId] || isDirectoryOpen()){
		return false
	}

	document.getElementById(`printDossier`).innerHTML = buildPrintDossierHtml(personId, options)
	document.body.classList.add(`dossierReady`)

	return true
}

function clearPrintDossier() {
	document.getElementById(`printDossier`).innerHTML = ``
	document.body.classList.remove(`dossierReady`)
}

// The dialog is closed first, the dossier is built from the choices, and the printer dialog opens a moment later so the closed dialog is not on the paper
function printDossier(event) {
	event.preventDefault()

	let options = readPrintOptions()

	closePrintDialog()

	if(renderPrintDossier(options)){
		setTimeout(() => window.print(), 100)
	}
}

// Enter prints from anywhere in the dialog except on a button or in the list, where it keeps its own meaning
document.getElementById(`printDialog`).addEventListener(`keydown`, (event) => {
	if(event.key != `Enter` || [`BUTTON`, `SELECT`].includes(event.target.tagName)){
		return
	}

	printDossier(event)
})

// Ctrl or Cmd with P opens the dialog, it is read before the keys of the page, when another dialog is open the key is left to the browser, whose print is covered by beforeprint below, and a second press while the dialog is open only keeps the browser from printing the page itself
document.addEventListener(`keydown`, (event) => {
	if(!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() != `p`){
		return
	}

	if(document.getElementById(`printDialog`).open){
		event.preventDefault()

		return
	}

	if(document.querySelector(`dialog[open]`)){
		return
	}

	if(openPrintDialog()){
		event.preventDefault()
	}
}, true)

// The way in from the menu of the browser, with the options that the dialog would have started with, when the dialog already made the dossier it is kept as it is
window.addEventListener(`beforeprint`, () => {
	if(document.body.classList.contains(`dossierReady`)){
		return
	}

	let person = persons[activeHistory.at(-1)]

	if(person){
		renderPrintDossier(getDefaultPrintOptions(person))
	}
})

window.addEventListener(`afterprint`, clearPrintDossier)
