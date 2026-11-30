// Tags, a general note and links on a person, this file is read after scripts.js and timeline.js and before relations.js, because relations.js starts the app when it is read, and the first drawing of the remembered person already needs the tags, the person is { tags : [`Veteran`], note : `...`, links : [`https://...`] }, none of the three is there when it is empty, the tint of every tag is remembered in tagPalette, so one tag looks the same on every person and in every place it is shown

// How long a tag may be, longer text is cut off
let maxTagLength = 40
let tagPaletteStorageKey = `tagPalette`

// The palette is { tagKey : { label, hue } }, the key is the tag in lower case so Veteran and veteran are one tag, the label is the way the tag was first written and is the way every person shows it, and the hue is the only thing that is random, the background, the border and the dark text are all worked out from it, so every tint is soft and readable, the palette is saved in the browser and goes along in the export file
let tagPalette = loadTagPalette()

// The tag key that the directory is filtered on, null shows everybody, and the key that the next opening of the directory starts with, which is only set by a tag pill on a profile, so the toolbar button always opens the whole directory
let activeDirectoryTagKey = null
let pendingDirectoryTagKey = null

// The person that the edit dialog is about, the tags that are in it right now, and the autocomplete list that is shown under the tag box with the row the arrow keys are on, minus one while none is
let personDetailsPersonId = null
let personDetailsDraftTags = []
let personDetailsSuggestionLabels = []
let personDetailsSuggestionIndex = -1

// A tag is typed as #Veteran or Veteran, the hashtag, commas and extra spaces are not part of it
function cleanTagText(text) {
	return `${text ?? ``}`
		.replace(/^[#\s]+/, ``)
		.replace(/[,\u0000-\u001f]/g, ` `)
		.replace(/\s+/g, ` `)
		.trim()
		.slice(0, maxTagLength)
		.trim()
}

function normalizeTagKey(text) {
	return cleanTagText(text).toLowerCase()
}

// The palette is made of plain objects, so a tag called constructor or __proto__ must not find or set anything on the object itself, every read and write goes through these two
function getTagPaletteEntry(tagKey) {
	return Object.hasOwn(tagPalette, tagKey) ? Object.getOwnPropertyDescriptor(tagPalette, tagKey).value : null
}

function setTagPaletteEntry(tagKey, tagEntry) {
	Object.defineProperty(tagPalette, tagKey, {
		value : tagEntry,
		enumerable : true,
		writable : true,
		configurable : true
	})
}

// Anything that is read from the browser or from a file is made safe first, an entry with no usable hue is dropped, so the tag gets a new one the next time it is used, and a label that is not the key written another way is replaced by the key as it was written
function sanitizeTagPalette(rawPalette) {
	let cleanedPalette = {}

	if(!isPlainObject(rawPalette)){
		return cleanedPalette
	}

	for(let [rawKey, rawEntry] of Object.entries(rawPalette)){
		let tagKey = normalizeTagKey(rawKey)
		let hue = Number(rawEntry?.hue)

		if(tagKey == `` || rawEntry?.hue === null || !Number.isFinite(hue)){
			continue
		}

		let labelText = typeof rawEntry.label == `string` && normalizeTagKey(rawEntry.label) == tagKey ? cleanTagText(rawEntry.label) : cleanTagText(rawKey)

		Object.defineProperty(cleanedPalette, tagKey, {
			value : {
				label : labelText,
				hue : ((Math.round(hue) % 360) + 360) % 360
			},
			enumerable : true,
			writable : true,
			configurable : true
		})
	}

	return cleanedPalette
}

function loadTagPalette() {
	try {
		return sanitizeTagPalette(JSON.parse(localStorage.getItem(tagPaletteStorageKey)))
	} catch {
		return {}
	}
}

// A full browser must not stop a tag from being used, the tint is then only kept until the page is closed
function saveTagPalette() {
	try {
		localStorage.setItem(tagPaletteStorageKey, JSON.stringify(tagPalette))
	} catch {
		// nothing to do, the palette is still in memory
	}
}

// A new tag gets a random hue, but of a few random tries the one that is furthest from the hues already used is taken, so two tags that are made after each other do not end up looking alike
function pickNewTagHue() {
	let usedHues = Object.values(tagPalette).map((tagEntry) => tagEntry.hue)
	let bestHue = Math.floor(Math.random() * 360)
	let bestDistance = -1

	for(let attempt = 0; attempt < 16; attempt++){
		let candidateHue = Math.floor(Math.random() * 360)
		let nearestDistance = usedHues.length == 0 ? 360 : Math.min(...usedHues.map((usedHue) => Math.min(Math.abs(usedHue - candidateHue), 360 - Math.abs(usedHue - candidateHue))))

		if(nearestDistance > bestDistance){
			bestDistance = nearestDistance
			bestHue = candidateHue
		}
	}

	return bestHue
}

// Answers the palette entry of a tag and makes it first when the tag has none, which is the moment a brand-new tag gets its tint, a tag with nothing in it has no entry
function resolveTagEntry(tagText) {
	let cleanedText = cleanTagText(tagText)

	if(cleanedText == ``){
		return null
	}

	let tagKey = cleanedText.toLowerCase()

	if(!getTagPaletteEntry(tagKey)){
		setTagPaletteEntry(tagKey, {
			label : cleanedText,
			hue : pickNewTagHue()
		})

		saveTagPalette()
	}

	return getTagPaletteEntry(tagKey)
}

// The tint as three colours that the stylesheet reads, a soft background, a border a little deeper, and nearly black text of the same hue, which stays readable on every hue
function buildTagStyleAttribute(tagEntry) {
	return `style="--tagBackground: hsl(${tagEntry.hue}, 75%, 90%); --tagBorder: hsl(${tagEntry.hue}, 45%, 72%); --tagText: hsl(${tagEntry.hue}, 45%, 18%)"`
}

// One pill, options are prefix (the hashtag of search results), clickHandler (the text of an onclick that can read this.dataset.tagKey), extraHtml (a count or a remove cross) and isSelected
function buildTagPillHtml(tagText, options = {}) {
	let tagEntry = resolveTagEntry(tagText)

	if(!tagEntry){
		return ``
	}

	let tagKey = normalizeTagKey(tagEntry.label)
	let clickAttribute = options.clickHandler ? ` onclick="${options.clickHandler}"` : ``

	return `<span class="tagPill${options.clickHandler ? ` clickable` : ``}${options.isSelected ? ` selected` : ``}" data-tag-key="${escapeHtml(tagKey)}" ${buildTagStyleAttribute(tagEntry)}${clickAttribute}>${options.prefix ?? ``}${escapeHtml(tagEntry.label)}${options.extraHtml ?? ``}</span>`
}

function personHasTag(person, tagKey) {
	return (person.tags ?? []).some((tagText) => normalizeTagKey(tagText) == tagKey)
}

// Every tag that is on at least one person with the number of people that have it, in alphabetical order, this is what the directory bar and the autocomplete list are made from
function getTagUsage() {
	let usage = new Map()

	for(let person of Object.values(persons)){
		for(let tagText of person.tags ?? []){
			let tagEntry = resolveTagEntry(tagText)

			if(!tagEntry){
				continue
			}

			let tagKey = normalizeTagKey(tagEntry.label)

			if(!usage.has(tagKey)){
				usage.set(tagKey, {
					tagKey : tagKey,
					label : tagEntry.label,
					count : 0
				})
			}

			usage.get(tagKey).count += 1
		}
	}

	return [...usage.values()].sort((firstUsage, secondUsage) => firstUsage.label.localeCompare(secondUsage.label))
}

// Makes the three new fields of a person safe, tags are cleaned, shown with the label of the palette so Veteran and veteran become one tag, and never listed twice, the note is trimmed, the links are a list of texts that are not empty, and a field with nothing in it is not kept, so a person who has none of them is saved exactly as before
function sanitizeTags(person) {
	let cleanedTags = []
	let seenKeys = new Set()

	for(let tagText of Array.isArray(person.tags) ? person.tags : []){
		let tagEntry = typeof tagText == `string` ? resolveTagEntry(tagText) : null

		if(!tagEntry || seenKeys.has(normalizeTagKey(tagEntry.label))){
			continue
		}

		seenKeys.add(normalizeTagKey(tagEntry.label))
		cleanedTags.push(tagEntry.label)
	}

	if(cleanedTags.length > 0){
		person.tags = cleanedTags
	} else {
		delete person.tags
	}

	migrateLegacyLinksToSources(person)

	let noteText = typeof person.note == `string` ? person.note.replace(/\r\n/g, `\n`).trim() : ``

	if(noteText != ``){
		person.note = noteText
	} else {
		delete person.note
	}
}

// A note or a source is one text now, the separate links of an older version are put at the end of that text, each as a source of its own, an address that is already in the text is not added twice, the links list of the person is removed, and the links of the relations, places and events become an empty list again because other code of the page expects the list to be there, this is done on every load and import so nothing that was saved is ever lost
function appendLegacyLinks(noteText, links) {
	let existingText = typeof noteText == `string` ? noteText : ``
	let missingLinks = sanitizeLinks({
		links : links
	}).filter((link) => !existingText.includes(link))

	return [existingText.trim(), ...missingLinks].filter((textPart) => textPart != ``).join(`\n---\n`)
}

// True from the moment any record had links that were moved, so the start and the import know that the migrated data has to be saved
let didMigrateLegacyLinks = false

function migrateLegacyLinksToSources(person) {
	if(Object.hasOwn(person, `links`) || Object.hasOwn(person, `link`)){
		person.note = appendLegacyLinks(person.note, Array.isArray(person.links) ? person.links : [person.link])
		didMigrateLegacyLinks = true
	}

	delete person.links
	delete person.link

	moveLegacyLinksInNode(person)

	delete person.links
}

// Everything that a person holds is walked, the names, the births, the deaths, the gender, the relations, the places and the life events, whatever list or object they are kept in, every record with links gets them at the end of its note, and its links list is an empty list again, because the code of the page expects the list to be there
function moveLegacyLinksInNode(node) {
	if(Array.isArray(node)){
		node.forEach(moveLegacyLinksInNode)

		return
	}

	if(!isPlainObject(node)){
		return
	}

	if(Array.isArray(node.links) || typeof node.link == `string`){
		let legacyLinks = Array.isArray(node.links) && node.links.length > 0 ? node.links : typeof node.link == `string` ? [node.link] : []
		let mergedNote = appendLegacyLinks(node.note, legacyLinks)

		if(legacyLinks.length > 0){
			didMigrateLegacyLinks = true
		}

		if(mergedNote != ``){
			node.note = mergedNote
		}

		node.links = []

		delete node.link
	}

	Object.values(node).forEach(moveLegacyLinksInNode)
}

// The tints of a file are taken over before its people are cleaned, so a tag that the file has a tint for keeps it, and a tag that it has none for gets a random one when the people are cleaned
function mergeImportedTagPalette(rawPalette) {
	for(let [tagKey, tagEntry] of Object.entries(sanitizeTagPalette(rawPalette))){
		setTagPaletteEntry(tagKey, tagEntry)
	}

	saveTagPalette()
}

// The export file gets the palette next to the people, an older file has none, and the import below copes with that
let originalBuildExportData = buildExportData

buildExportData = () => ({
	...originalBuildExportData(),
	tagPalette : tagPalette
})

// An import takes the tints first and then cleans the tags of every person
let originalApplyImport = applyImport

applyImport = (data) => {
	mergeImportedTagPalette(data.tagPalette)

	Object.values(data.persons).forEach(sanitizeTags)

	originalApplyImport(data)

	moveLegacyLinksAfterLoad()
}

// The people of the browser are cleaned before the first drawing, before the saved copy is remembered, so cleaning never counts as a change
let originalStartApp = startApp

startApp = () => {
	didMigrateLegacyLinks = false

	Object.values(persons).forEach(sanitizeTags)

	if(didMigrateLegacyLinks){
		saveData()
	}

	originalStartApp()

	moveLegacyLinksAfterLoad()
}

// The cleaning of the page can rebuild a relation, a place or an event, so the links are moved a second time when the page is ready, and when that finds any, the result is saved and the person on screen is drawn again
function moveLegacyLinksAfterLoad() {
	didMigrateLegacyLinks = false

	Object.values(persons).forEach(sanitizeTags)

	if(didMigrateLegacyLinks){
		saveData()
		viewPerson()
	}
}

// The header island gets the tags, the note and the links to the right of the name, the tags are pills with no hashtag and clicking one opens the directory filtered on it, a note that is longer than four lines is cut with a Show more, the edit action is the way into the edit dialog
let originalViewPerson = viewPerson

viewPerson = (...viewArguments) => {
	originalViewPerson(...viewArguments)

	renderPersonAbout()
}

function buildPersonAboutLinkHtml(link) {
	return isWebAddress(link)
		? `<a class="sourceLink" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">${escapeHtml(getLinkLabel(link))}</a>`
		: `<span>${escapeHtml(link)}</span>`
}

function renderPersonAbout() {
	let aboutElement = document.getElementById(`headerAbout`)
	let person = persons[activeHistory.at(-1)]

	if(!person || isDirectoryOpen()){
		aboutElement.innerHTML = ``

		return
	}

	let tagsHtml = (person.tags ?? [])
		.map((tagText) => buildTagPillHtml(tagText, {
			clickHandler : `openDirectoryForTag(this.dataset.tagKey)`
		}))
		.join(``)
	let hasContent = tagsHtml != `` || Boolean(person.note)
	let noteHtml = person.note ? `<div class="note collapsed">${buildNoteHtml(person.note)}</div><span class="noteToggle" onclick="togglePersonNote(this)" hidden>Show more</span>` : ``

	aboutElement.classList.toggle(`blank`, !hasContent)

	aboutElement.innerHTML = `<div class="top"><div class="tags">${tagsHtml}</div><span class="aboutEdit" onclick="openPersonDetails()">${hasContent ? `edit` : `+ Tags &amp; note`}</span></div>${noteHtml}`

	let noteElement = aboutElement.querySelector(`.note`)
	let toggleElement = aboutElement.querySelector(`.noteToggle`)

	if(noteElement && toggleElement){
		toggleElement.hidden = noteElement.scrollHeight <= noteElement.clientHeight + 1
	}
}

function togglePersonNote(toggleElement) {
	let isCollapsed = toggleElement.previousElementSibling.classList.toggle(`collapsed`)

	toggleElement.textContent = isCollapsed ? `Show more` : `Show less`
}

// A tag pill on a profile opens the directory with that tag already chosen, any other way of opening the directory shows everybody
let originalOpenDirectory = openDirectory

openDirectory = () => {
	activeDirectoryTagKey = pendingDirectoryTagKey
	pendingDirectoryTagKey = null

	originalOpenDirectory()
}

function openDirectoryForTag(tagKey) {
	pendingDirectoryTagKey = tagKey

	openDirectory()
}

// Only the people with the chosen tag are kept in the groups, the cross-references under a birth name are kept for the same people, and a group that is left with nobody is dropped
let originalGetDirectoryGroups = getDirectoryGroups

getDirectoryGroups = () => {
	let groups = originalGetDirectoryGroups()

	if(activeDirectoryTagKey === null){
		return groups
	}

	return groups
		.map((group) => ({
			...group,
			entries : group.entries.filter((entry) => personHasTag(entry.person, activeDirectoryTagKey))
		}))
		.filter((group) => group.entries.length > 0)
}

// The bar of every tag that is in use sits under the header of the directory, with the number of people for each, choosing the tag that is already chosen clears the filter again, and so does the clear button, a tag that nobody has any more can not stay chosen
function buildDirectoryTagBarHtml(tagUsage) {
	let pillsHtml = tagUsage
		.map((usage) => buildTagPillHtml(usage.label, {
			clickHandler : `toggleDirectoryTag(this.dataset.tagKey)`,
			extraHtml : `<span class="count">${usage.count}</span>`,
			isSelected : usage.tagKey == activeDirectoryTagKey
		}))
		.join(``)
	let clearHtml = activeDirectoryTagKey === null ? `` : `<span class="clearTag" onclick="toggleDirectoryTag(null)">Clear filter \u00d7</span>`

	return `<div class="tagBar${activeDirectoryTagKey === null ? `` : ` filtering`}">${pillsHtml}${clearHtml}</div>`
}

let originalRenderDirectory = renderDirectory

renderDirectory = () => {
	let tagUsage = getTagUsage()

	if(activeDirectoryTagKey !== null && !tagUsage.some((usage) => usage.tagKey == activeDirectoryTagKey)){
		activeDirectoryTagKey = null
	}

	originalRenderDirectory()

	let headerElement = document.querySelector(`#directory > .header`)

	if(headerElement && tagUsage.length > 0){
		headerElement.insertAdjacentHTML(`afterend`, buildDirectoryTagBarHtml(tagUsage))
	}
}

function toggleDirectoryTag(tagKey) {
	activeDirectoryTagKey = tagKey === null || tagKey === activeDirectoryTagKey ? null : tagKey

	clearDirectoryFocus()
	renderDirectory()
}

// The search box is read by the main search only, the relations dialogs ask for matches with their own words and keep the old behaviour, a word matches when it is in the name, in a tag or in the note, a word with a hashtag in front is only looked for in the tags, and a hashtag alone matches every person that has a tag
let originalFindPersonMatches = findPersonMatches
let originalBuildSearchResultHtml = buildSearchResultHtml

function isMainSearchQuery(terms) {
	return splitSearchTerms(document.getElementById(`search`).value).join(` `) == terms.join(` `)
}

findPersonMatches = (terms) => {
	if(!isMainSearchQuery(terms)){
		return originalFindPersonMatches(terms)
	}

	let tagTerms = terms.map((term) => term.replace(/^#+/, ``)).filter((tagTerm) => tagTerm != ``)
	let isAllTagsQuery = terms.some((term) => /^#+$/.test(term))
	let matches = []

	for(let [id, person] of Object.entries(persons)){
		let preferredName = getPreferredName(person)
		let tagTexts = (person.tags ?? []).map((tagText) => tagText.toLowerCase())
		let noteText = getNotePlainText(person.note ?? ``).toLowerCase()
		let isTermMatching = (term, nameText) => {
			let tagTerm = term.replace(/^#+/, ``)
			let isTagMatching = tagTerm == `` ? tagTexts.length > 0 : tagTexts.some((tagText) => tagText.includes(tagTerm))

			if(term.startsWith(`#`)){
				return isTagMatching
			}

			return nameText.includes(term) || isTagMatching || noteText.includes(term)
		}
		let matchedName = [preferredName, ...(person.names?.variants ?? [])].find((name) => {
			let nameText = formatNameSearchText(name).toLowerCase()

			return terms.every((term) => isTermMatching(term, nameText))
		})

		if(!matchedName){
			continue
		}

		matches.push({
			id : id,
			text : formatNameTextWithBirth(matchedName),
			isPreferred : matchedName === preferredName,
			label : getNameLabel(person),
			matchedTags : isAllTagsQuery ? [...(person.tags ?? [])] : (person.tags ?? []).filter((tagText) => tagTerms.some((tagTerm) => tagText.toLowerCase().includes(tagTerm)))
		})
	}

	return matches.sort((firstMatch, secondMatch) => firstMatch.text.localeCompare(secondMatch.text))
}

// The tags that matched are on the right of the row as pills with a hashtag, a row with no matching tag is drawn exactly as before
buildSearchResultHtml = (match, terms) => {
	let resultHtml = originalBuildSearchResultHtml(match, terms)

	if(!match.matchedTags || match.matchedTags.length == 0){
		return resultHtml
	}

	let tagsHtml = match.matchedTags
		.map((tagText) => buildTagPillHtml(tagText, {
			prefix : `#`
		}))
		.join(``)

	return resultHtml
		.replace(`class="result"`, `class="result hasTags"`)
		.replace(/<\/div>$/, `<div class="tags">${tagsHtml}</div></div>`)
}

// The edit dialog holds the tags, the note and the links of the person on screen, it is opened by the edit action of the header, nothing is changed until Save is pressed
function openPersonDetails() {
	let personId = activeHistory.at(-1)
	let person = persons[personId]

	if(!person){
		return
	}

	personDetailsPersonId = personId
	personDetailsDraftTags = [...(person.tags ?? [])]
	personDetailsSuggestionIndex = -1

	document.getElementById(`personDetailsTitle`).textContent = `Edit ${getNameLabel(person)}`
	document.getElementById(`personNote`).value = person.note ?? ``
	document.getElementById(`personTagInput`).value = ``

	renderPersonTagPills()

	document.getElementById(`personTagSuggestions`).innerHTML = ``
	document.getElementById(`personDetailsDialog`).showModal()
}

function closePersonDetails() {
	document.getElementById(`personDetailsDialog`).close()
}

function renderPersonTagPills() {
	document.getElementById(`personTagPills`).innerHTML = personDetailsDraftTags
		.map((tagText, index) => buildTagPillHtml(tagText, {
			extraHtml : `<span class="remove" title="Remove" onclick="removePersonDraftTag(${index})">\u00d7</span>`
		}))
		.join(``)
}

// Tags that are already on the person are not offered, the ones that start with what is typed come first, and then the ones that more people have, the last row adds exactly what was typed, which is a new tag when nobody has it yet
function getTagSuggestions(queryText) {
	let queryKey = cleanTagText(queryText).toLowerCase()
	let draftKeys = new Set(personDetailsDraftTags.map(normalizeTagKey))

	return getTagUsage()
		.filter((usage) => !draftKeys.has(usage.tagKey) && usage.tagKey.includes(queryKey))
		.sort((firstUsage, secondUsage) => (secondUsage.tagKey.startsWith(queryKey) - firstUsage.tagKey.startsWith(queryKey)) || secondUsage.count - firstUsage.count || firstUsage.label.localeCompare(secondUsage.label))
		.slice(0, 8)
}

function renderPersonTagSuggestions() {
	let suggestionsElement = document.getElementById(`personTagSuggestions`)
	let queryText = cleanTagText(document.getElementById(`personTagInput`).value)
	let queryKey = queryText.toLowerCase()
	let suggestions = getTagSuggestions(queryText)
	let draftKeys = new Set(personDetailsDraftTags.map(normalizeTagKey))
	let hasCreateRow = queryText != `` && !draftKeys.has(queryKey) && !suggestions.some((usage) => usage.tagKey == queryKey)

	personDetailsSuggestionLabels = suggestions.map((usage) => usage.label)
	personDetailsSuggestionIndex = Math.min(personDetailsSuggestionIndex, personDetailsSuggestionLabels.length - 1)

	let suggestionsHtml = suggestions
		.map((usage, index) => `<div class="suggestion${index == personDetailsSuggestionIndex ? ` selected` : ``}" data-tag-label="${escapeHtml(usage.label)}" onclick="choosePersonTagSuggestion(this.dataset.tagLabel)">${buildTagPillHtml(usage.label)}<span class="count">${describeCount(usage.count, `person`, `people`)}</span></div>`)
		.join(``)
	let createHtml = hasCreateRow ? `<div class="suggestion create" data-tag-label="${escapeHtml(queryText)}" onclick="choosePersonTagSuggestion(this.dataset.tagLabel)"><span class="createText">Add \u201c${escapeHtml(queryText)}\u201d</span></div>` : ``

	suggestionsElement.innerHTML = `${suggestionsHtml}${createHtml}`
}

// Adds a tag to the list of the dialog, a tag that is already there is not added again, and a tag that nobody has used gets its tint here, which is the moment it is made
function addPersonDraftTag(tagText) {
	let tagEntry = resolveTagEntry(tagText)

	if(!tagEntry){
		return
	}

	if(!personDetailsDraftTags.some((draftTag) => normalizeTagKey(draftTag) == normalizeTagKey(tagEntry.label))){
		personDetailsDraftTags.push(tagEntry.label)
	}
}

function removePersonDraftTag(index) {
	personDetailsDraftTags.splice(index, 1)

	renderPersonTagPills()
	renderPersonTagSuggestions()
	document.getElementById(`personTagInput`).focus()
}

// Clicking a suggestion, or Enter or a comma in the box, adds the tag, empties the box and keeps the cursor in it so the next tag can be typed straight away
function choosePersonTagSuggestion(tagText) {
	let inputElement = document.getElementById(`personTagInput`)

	addPersonDraftTag(tagText)

	inputElement.value = ``
	personDetailsSuggestionIndex = -1

	renderPersonTagPills()
	renderPersonTagSuggestions()

	inputElement.focus()
}

// A comma that is typed or pasted ends a tag, everything before the last comma is added and the rest stays in the box, every other keystroke only draws the list again from the top
function handlePersonTagInput() {
	let inputElement = document.getElementById(`personTagInput`)

	if(inputElement.value.includes(`,`)){
		let parts = inputElement.value.split(`,`)

		inputElement.value = parts.pop()

		for(let part of parts){
			addPersonDraftTag(part)
		}

		renderPersonTagPills()
	}

	personDetailsSuggestionIndex = -1

	renderPersonTagSuggestions()
}

// Enter and a comma add the row the arrows are on, or what is typed when no row is chosen, Enter never saves the dialog from this box, the arrows move through the list, and Backspace in an empty box takes the last tag away
function handlePersonTagKey(event) {
	let inputElement = event.target

	if(event.key == `Enter` || event.key == `,`){
		event.preventDefault()

		if(event.key == `Enter` && personDetailsSuggestionIndex != -1){
			choosePersonTagSuggestion(personDetailsSuggestionLabels[personDetailsSuggestionIndex])
		} else {
			choosePersonTagSuggestion(inputElement.value)
		}
	} else if(event.key == `ArrowDown` || event.key == `ArrowUp`){
		if(personDetailsSuggestionLabels.length == 0){
			return
		}

		event.preventDefault()

		personDetailsSuggestionIndex = event.key == `ArrowDown` ? Math.min(personDetailsSuggestionIndex + 1, personDetailsSuggestionLabels.length - 1) : Math.max(personDetailsSuggestionIndex - 1, -1)

		renderPersonTagSuggestions()
	} else if(event.key == `Backspace` && inputElement.value == `` && personDetailsDraftTags.length > 0){
		removePersonDraftTag(personDetailsDraftTags.length - 1)
	}
}

// The list is shown while the box has the focus, the mouse is kept from taking the focus when it presses on the list, so a click still reaches the row
function showPersonTagSuggestions() {
	personDetailsSuggestionIndex = -1

	renderPersonTagSuggestions()
}

function hidePersonTagSuggestions() {
	document.getElementById(`personTagSuggestions`).innerHTML = ``

	personDetailsSuggestionIndex = -1
}

// Saves what is in the dialog on the person, text that was typed in the tag box and not yet added is added first, the person is cleaned like everywhere else, which drops what is empty, and the profile is drawn again, which also saves
function savePersonDetails(event) {
	event.preventDefault()

	let person = persons[personDetailsPersonId]

	if(!person){
		closePersonDetails()

		return
	}

	addPersonDraftTag(document.getElementById(`personTagInput`).value)

	person.tags = [...personDetailsDraftTags]
	person.note = document.getElementById(`personNote`).value

	sanitizeTags(person)
	saveData()
	closePersonDetails()
	viewPerson(personDetailsPersonId)
}

// A person who is mentioned in a note or a source is saved as the token @[id|name], the id is what the link follows, so a rename never breaks it, and the name in the token is only the last known one, it is shown as plain text when the person has been deleted, the boxes in which a mention can be typed are made by sources.js, this part holds the helpers that only read text

// The name as it is written in a note, the given name, the nickname in single quotes and the family name, the characters that the token uses are left out
function formatMentionName(person) {
	let name = getPreferredName(person)
	let nameText = [name.firstName, name.nickname ? `'${name.nickname}'` : null, name.lastName]
		.filter((namePart) => namePart)
		.join(` `)

	return (nameText || getNameLabel(person)).replace(/[\[\]|]/g, ``)
}

function escapeRegularExpression(text) {
	return text.replace(/[.*+?^${}()|[\]\\]/g, `\\$&`)
}

// The note as readable text, which is what the search looks through
function getNotePlainText(noteText) {
	return noteText.replace(/\r?\n---\r?\n/g, `\n`).replace(/@\[(\d+)(?:\|([^\]]*))?\]/g, (token, personId, cachedLabel) => persons[Number(personId)] ? `@${formatMentionName(persons[Number(personId)])}` : `@${cachedLabel || ``}`)
}

// Web addresses in a note lose the punctuation that ends a sentence, and a closing bracket only when it has no opening bracket in the address
function trimNoteUrl(url) {
	let trimmedUrl = url

	while(trimmedUrl.length > 0){
		let lastCharacter = trimmedUrl.at(-1)
		let openingCharacter = {
			')' : `(`,
			']' : `[`,
			'}' : `{`
		}[lastCharacter]

		if(`.,;:!?'"`.includes(lastCharacter) || (openingCharacter && trimmedUrl.split(lastCharacter).length > trimmedUrl.split(openingCharacter).length)){
			trimmedUrl = trimmedUrl.slice(0, -1)
		} else {
			break
		}
	}

	return trimmedUrl
}

// The note of the header, every piece of text is escaped on its own, a mention is a link to the person with the name they have now, a mention of a deleted person is plain text, and a web address is drawn like every other link of the page
function buildNoteHtml(noteText) {
	let sourceTexts = noteText.split(/\r?\n---\r?\n/)

	if(sourceTexts.length == 1){
		return buildSingleNoteHtml(noteText)
	}

	return sourceTexts
		.filter((sourceText) => sourceText.trim() != ``)
		.map((sourceText) => `<span class="sourceItem">${buildSingleNoteHtml(sourceText)}</span>`)
		.join(``)
}

// One source, or a whole note, as html
function buildSingleNoteHtml(noteText) {
	let html = ``
	let position = 0

	for(let match of noteText.matchAll(/@\[(\d+)(?:\|([^\]]*))?\]|https?:\/\/[^\s<>"']+/gi)){
		html += escapeHtml(noteText.slice(position, match.index))
		position = match.index + match[0].length

		if(match[1] !== undefined){
			let person = persons[Number(match[1])]

			html += person ? `<span class="mention" data-person-id="${Number(match[1])}" onclick="event.stopPropagation(); viewPerson(this.dataset.personId)">${escapeHtml(formatMentionName(person))}${buildBirthNameCueHtml(person)}</span>` : escapeHtml(`@${match[2] || `Unknown person`}`)
		} else {
			let url = trimNoteUrl(match[0])

			position = match.index + url.length
			html += url == `` ? `` : buildPersonAboutLinkHtml(url)
		}
	}

	return `${html}${escapeHtml(noteText.slice(position))}`
}

// The people whose given name, nickname, family name or birth name hold every word typed, a year of birth and of death tells people with the same name apart
function findMentionMatches(queryText) {
	let terms = splitSearchTerms(queryText)

	return Object.entries(persons)
		.filter(([personId, person]) => [getPreferredName(person), ...(person.names?.variants ?? [])].some((name) => {
			let nameText = formatNameSearchText(name).toLowerCase()

			return terms.every((term) => nameText.includes(term))
		}))
		.map(([personId, person]) => ({
			personId : Number(personId),
			label : formatMentionName(person),
			birthNameCueHtml : buildBirthNameCueHtml(person),
			cueText : [getPreferredDate(person, `birth`)?.year != null ? `b. ${getPreferredDate(person, `birth`).year}` : null, getPreferredDate(person, `death`)?.year != null ? `d. ${getPreferredDate(person, `death`).year}` : null].filter((cuePart) => cuePart).join(` \u00b7 `)
		}))
		.sort((firstMatch, secondMatch) => firstMatch.label.localeCompare(secondMatch.label))
		.slice(0, 6)
}

