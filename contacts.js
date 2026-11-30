// Contact information of a person, this file is read after print.js and before relations.js, because relations.js starts the app when it is read, and this file wraps startApp, applyImport, the header of tags.js, the edit dialog of tags.js and the search, the person is { contacts : [ { type : `phone`, label : `Work`, value : `0412 345 678`, isPast : true } ] }, the type is one of phone, email, address, social and other, the label and isPast are only there when they are used, and a person with no contact is saved exactly as before, so the export and the import carry the list along with everything else

let contactTypes = [`phone`, `email`, `address`, `social`, `other`]

let contactTypeLabels = {
	phone : `Phone`,
	email : `Email`,
	address : `Address`,
	social : `Social / Web`,
	other : `Other`
}

// What the value box asks for, per type, and the kind of keyboard a phone shows for it
let contactValuePlaceholders = {
	phone : `Phone number`,
	email : `Email address`,
	address : `Street address`,
	social : `Handle or web address`,
	other : `Details`
}

let contactInputModes = {
	phone : `tel`,
	email : `email`,
	address : `text`,
	social : `text`,
	other : `text`
}

// Longer text is cut off when it is saved, an address can be long, a label is a word or two
let maxContactValueLength = 300
let maxContactLabelLength = 40

// How long the small Copied feedback stays over a pill
let contactTipMilliseconds = 1300

// The inside of the small icons, they are drawn with a line in the colour of the text, so they follow the pill
let contactIconPaths = {
	phone : `<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>`,
	email : `<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>`,
	address : `<path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z"/><circle cx="12" cy="10" r="2.5"/>`,
	social : `<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>`,
	other : `<circle cx="12" cy="12" r="3"/>`,
	copy : `<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>`
}

// The person whose past contacts are shown on the profile, a profile always opens with them hidden, and a timer for each pill that is showing its Copied feedback
let pastContactsPersonId = null
let contactTipTimers = new WeakMap()

function buildContactIconHtml(iconKey) {
	return `<span class="icon"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${contactIconPaths[iconKey] ?? contactIconPaths.other}</svg></span>`
}

// The text of a box is one line, whatever was pasted into it, and is cut off at the longest allowed
function cleanContactText(text, maxLength) {
	return `${text ?? ``}`
		.replace(/\s+/g, ` `)
		.trim()
		.slice(0, maxLength)
		.trim()
}

// Makes the list of a person safe, an entry with no value is dropped, an unknown type becomes other, the same value of the same type that is entered twice is kept once, and a person with nothing left has no contacts at all, the cleaning can be done again and again and changes nothing the second time, so it is done on every load and import
function sanitizeContacts(person) {
	let cleanedContacts = []
	let seenKeys = new Set()

	for(let rawContact of Array.isArray(person.contacts) ? person.contacts : []){
		if(!isPlainObject(rawContact) || typeof rawContact.value != `string`){
			continue
		}

		let valueText = cleanContactText(rawContact.value, maxContactValueLength)
		let labelText = cleanContactText(rawContact.label, maxContactLabelLength)
		let typeValue = contactTypes.includes(rawContact.type) ? rawContact.type : `other`
		let isPast = rawContact.isPast === true
		let contactKey = `${typeValue}|${valueText.toLowerCase()}|${isPast}`

		if(valueText == `` || seenKeys.has(contactKey)){
			continue
		}

		seenKeys.add(contactKey)

		cleanedContacts.push({
			type : typeValue,
			...(labelText == `` ? {} : { label : labelText }),
			value : valueText,
			...(isPast ? { isPast : true } : {})
		})
	}

	if(cleanedContacts.length > 0){
		person.contacts = cleanedContacts
	} else {
		delete person.contacts
	}
}

// The entries of a person that are in use now or are past, each with its place in the saved list, because the pills on the profile find their entry by that place
function getContactEntries(person, isPast) {
	return (Array.isArray(person?.contacts) ? person.contacts : [])
		.map((contact, index) => ({
			...contact,
			index : index
		}))
		.filter((contact) => (contact.isPast === true) == isPast)
}

// The way a value can be used, a link for a phone, an email address or a web address, and nothing for the rest, which are only copied, a link is only made when the value looks right, and only web addresses are ever opened, so a pasted javascript: text can never run
function getContactWebAddress(value) {
	let valueText = value.trim()
	let addressText = ``

	if(/\s/.test(valueText)){
		return null
	}

	if(isWebAddress(valueText)){
		addressText = valueText
	} else if(/^[^\s@\/]+\.[a-z]{2,}(?:[\/?#:]\S*)?$/i.test(valueText)){
		addressText = `https://${valueText}`
	} else {
		return null
	}

	try {
		return new URL(addressText).href
	} catch {
		return null
	}
}

function getContactDialText(value) {
	let dialText = value.trim().replace(/[^\d+]/g, ``).replace(/(?!^)\+/g, ``)

	return dialText.replace(/\D/g, ``).length >= 3 ? dialText : null
}

function getContactEmailAddress(value) {
	let valueText = value.trim()

	return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valueText) ? valueText : null
}

// What clicking the pill does, href is the link, isExternal opens a new tab, and hint is the tooltip, without a link the whole pill copies
function getContactAction(contact) {
	if(contact.type == `phone` && getContactDialText(contact.value)){
		return {
			href : `tel:${getContactDialText(contact.value)}`,
			isExternal : false,
			hint : `Call`
		}
	}

	if(contact.type == `email` && getContactEmailAddress(contact.value)){
		return {
			href : `mailto:${getContactEmailAddress(contact.value)}`,
			isExternal : false,
			hint : `Send email`
		}
	}

	if(contact.type == `social` && getContactWebAddress(contact.value)){
		return {
			href : getContactWebAddress(contact.value),
			isExternal : true,
			hint : `Open in a new tab`
		}
	}

	return null
}

// One pill, a link with a small copy button beside it when the value can be used as a link, and a pill that copies when it can not, every piece of text is escaped, the entry is found again by its place in the list when it is clicked, so no value is ever put in an attribute that runs code
function buildContactPillHtml(contact) {
	let action = getContactAction(contact)
	let typeLabel = contactTypeLabels[contact.type]
	let prefixHtml = contact.label ? `<span class="prefix">${escapeHtml(contact.label)}</span>` : ``
	let innerHtml = `${buildContactIconHtml(contact.type)}${prefixHtml}<span class="value">${escapeHtml(contact.value)}</span>`
	let pastClass = contact.isPast ? ` past` : ``
	let tipHtml = `<span class="copiedTip"></span>`

	if(action){
		let targetAttributes = action.isExternal ? ` target="_blank" rel="noopener noreferrer"` : ``

		return `<span class="contactPill ${escapeHtml(contact.type)}${pastClass}" data-contact-index="${contact.index}"><a class="contactLink" href="${escapeHtml(action.href)}"${targetAttributes} title="${escapeHtml(`${typeLabel} \u00b7 ${action.hint}`)}">${innerHtml}</a><span class="contactCopy" title="Copy" onclick="copyContactFromPill(this)">${buildContactIconHtml(`copy`)}</span>${tipHtml}</span>`
	}

	return `<span class="contactPill ${escapeHtml(contact.type)}${pastClass} clickable" data-contact-index="${contact.index}" title="${escapeHtml(`${typeLabel} \u00b7 Click to copy`)}" onclick="copyContactFromPill(this)">${innerHtml}${tipHtml}</span>`
}

// Copies with the clipboard of the browser, and when that is not allowed, as on a page that is opened from a file, with a hidden text box, the answer says whether it worked
async function copyTextToClipboard(text) {
	try {
		await navigator.clipboard.writeText(text)

		return true
	} catch {
		// the clipboard of the browser is not allowed here, the older way below is tried
	}

	let textareaElement = document.createElement(`textarea`)
	let didCopy = false

	textareaElement.value = text
	textareaElement.style.opacity = `0`
	textareaElement.style.position = `fixed`

	document.body.appendChild(textareaElement)

	textareaElement.select()

	try {
		didCopy = document.execCommand(`copy`)
	} catch {
		didCopy = false
	}

	textareaElement.remove()

	return didCopy
}

// The small tip over the pill, it goes away by itself, and a second copy while it is showing starts the time again
function showContactTip(pillElement, tipText) {
	let tipElement = pillElement.querySelector(`.copiedTip`)

	if(!tipElement){
		return
	}

	tipElement.textContent = tipText
	tipElement.classList.add(`visible`)

	clearTimeout(contactTipTimers.get(pillElement))

	contactTipTimers.set(pillElement, setTimeout(() => tipElement.classList.remove(`visible`), contactTipMilliseconds))
}

async function copyContactFromPill(element) {
	let pillElement = element.closest(`.contactPill`)
	let contact = persons[activeHistory.at(-1)]?.contacts?.[Number(pillElement?.dataset.contactIndex)]

	if(!contact){
		return
	}

	showContactTip(pillElement, (await copyTextToClipboard(contact.value)) ? `Copied` : `Copy failed`)
}

function togglePastContacts() {
	let personId = activeHistory.at(-1)

	pastContactsPersonId = pastContactsPersonId === personId ? null : personId

	renderPersonAbout()
}

// The pills go under the tags and above the note in the header island, a person with only a note or tags is drawn exactly as before, a person with contacts is never drawn as blank, so the island has its edge, and the past ones stay out of sight behind a muted toggle, when the person has no content at all the edit action says that contacts can be added too
let originalRenderPersonAbout = renderPersonAbout

renderPersonAbout = () => {
	originalRenderPersonAbout()

	let aboutElement = document.getElementById(`headerAbout`)
	let personId = activeHistory.at(-1)
	let person = persons[personId]

	if(!person || isDirectoryOpen()){
		return
	}

	let activeContacts = getContactEntries(person, false)
	let pastContacts = getContactEntries(person, true)
	let editElement = aboutElement.querySelector(`.aboutEdit`)

	if(activeContacts.length == 0 && pastContacts.length == 0){
		if(aboutElement.classList.contains(`blank`) && editElement){
			editElement.innerHTML = `+ Tags, note &amp; contacts`
		}

		return
	}

	let arePastShown = pastContactsPersonId === personId && pastContacts.length > 0
	let pastToggleHtml = pastContacts.length == 0 ? `` : `<span class="pastToggle" onclick="togglePastContacts()">${arePastShown ? `Hide past contacts` : `Past contacts (${pastContacts.length})`}</span>`
	let pastHtml = arePastShown ? pastContacts.map(buildContactPillHtml).join(``) : ``

	aboutElement.classList.remove(`blank`)

	if(editElement && editElement.textContent.startsWith(`+`)){
		editElement.textContent = `edit`
	}

	aboutElement.querySelector(`.top`)?.insertAdjacentHTML(`afterend`, `<div class="contacts">${activeContacts.map(buildContactPillHtml).join(``)}${pastToggleHtml}${pastHtml}</div>`)
}

// The rows of the edit dialog, each row is a type, a value, a remove cross, and under them a label and the Past box, the row at the end is always an empty one, as soon as it is typed into another empty one is added under it, the extra line of an empty row is hidden, and the cross is only there on a row with something in it
function buildContactRowHtml(contact) {
	let typeOptionsHtml = contactTypes
		.map((contactType) => `<option value="${contactType}"${contactType == contact.type ? ` selected` : ``}>${escapeHtml(contactTypeLabels[contactType])}</option>`)
		.join(``)
	let isBlank = contact.value == ``

	return `<div class="contactRow${isBlank ? ` blank` : ``}"><div class="main"><select class="type" aria-label="Type">${typeOptionsHtml}</select><input class="value" type="text" inputmode="${contactInputModes[contact.type]}" maxlength="${maxContactValueLength}" placeholder="${escapeHtml(contactValuePlaceholders[contact.type])}" value="${escapeHtml(contact.value)}" autocomplete="off" autocapitalize="off" spellcheck="false"><span class="remove" title="Remove" onclick="removeContactRow(this)">\u00d7</span></div><div class="options"><input class="label" type="text" maxlength="${maxContactLabelLength}" placeholder="${contact.type == `other` ? `Label (e.g. Fax)` : `Label (e.g. Work)`}" value="${escapeHtml(contact.label ?? ``)}" autocomplete="off"><label class="past"><input type="checkbox"${contact.isPast ? ` checked` : ``}>Past</label></div></div>`
}

function renderPersonContactRows(contacts) {
	let lastType = contacts.at(-1)?.type ?? `phone`

	document.getElementById(`personContactRows`).innerHTML = [
		...contacts,
		{
			type : lastType,
			value : ``
		}
	]
		.map(buildContactRowHtml)
		.join(``)
}

function getContactRowElements() {
	return [...document.getElementById(`personContactRows`).querySelectorAll(`.contactRow`)]
}

// A type that is chosen changes what the value box asks for, the text that is already typed is kept
function updateContactRowPlaceholders(rowElement) {
	let typeValue = rowElement.querySelector(`.type`).value
	let valueElement = rowElement.querySelector(`.value`)

	valueElement.placeholder = contactValuePlaceholders[typeValue]
	valueElement.inputMode = contactInputModes[typeValue]

	rowElement.querySelector(`.label`).placeholder = typeValue == `other` ? `Label (e.g. Fax)` : `Label (e.g. Work)`
}

// The list always ends with one empty row, the new one starts with the type of the row before it, because people tend to enter several of a kind in a row, and an empty row that is left behind at the end is taken away when the cursor is not in it
function ensureTrailingContactRow() {
	let containerElement = document.getElementById(`personContactRows`)
	let rowElements = getContactRowElements()
	let lastRowElement = rowElements.at(-1)

	if(!lastRowElement || !lastRowElement.classList.contains(`blank`)){
		containerElement.insertAdjacentHTML(`beforeend`, buildContactRowHtml({
			type : lastRowElement?.querySelector(`.type`).value ?? `phone`,
			value : ``
		}))

		return
	}

	let previousRowElement = rowElements.at(-2)

	if(previousRowElement && previousRowElement.classList.contains(`blank`) && !lastRowElement.contains(document.activeElement)){
		lastRowElement.remove()
	}
}

function handleContactRowInput(event) {
	let rowElement = event.target.closest(`.contactRow`)

	if(!rowElement){
		return
	}

	if(event.target.classList.contains(`type`)){
		updateContactRowPlaceholders(rowElement)
	}

	rowElement.classList.toggle(`blank`, rowElement.querySelector(`.value`).value.trim() == ``)

	ensureTrailingContactRow()
}

// An empty row in the middle of the list is taken away when the cursor leaves it, the check waits a moment so the row that gets the cursor next is known
function handleContactRowFocusOut(event) {
	let rowElement = event.target.closest(`.contactRow`)

	if(!rowElement){
		return
	}

	setTimeout(() => {
		if(!rowElement.isConnected || rowElement.contains(document.activeElement)){
			return
		}

		let rowElements = getContactRowElements()

		if(rowElement.classList.contains(`blank`) && rowElements.length > 1 && rowElement !== rowElements.at(-1)){
			rowElement.remove()
		}

		ensureTrailingContactRow()
	}, 0)
}

function removeContactRow(removeElement) {
	removeElement.closest(`.contactRow`)?.remove()

	ensureTrailingContactRow()
}

// What is in the rows, in the order of the rows, nothing is cleaned here, sanitizeContacts does that
function readPersonContactRows() {
	return getContactRowElements().map((rowElement) => ({
		type : rowElement.querySelector(`.type`).value,
		label : rowElement.querySelector(`.label`).value,
		value : rowElement.querySelector(`.value`).value,
		isPast : rowElement.querySelector(`.past>input`).checked
	}))
}

let contactEditorElement = document.getElementById(`personContactRows`)

contactEditorElement.addEventListener(`input`, handleContactRowInput)
contactEditorElement.addEventListener(`change`, handleContactRowInput)
contactEditorElement.addEventListener(`focusout`, handleContactRowFocusOut)

// The dialog of tags.js opens with the rows of the person, nothing is changed until Save is pressed, and Save takes the rows before the dialog of tags.js saves and draws the profile again, which is also what shows the new pills
let originalOpenPersonDetails = openPersonDetails

openPersonDetails = () => {
	originalOpenPersonDetails()

	let person = persons[personDetailsPersonId]

	if(person){
		renderPersonContactRows(person.contacts ?? [])
	}
}

let originalSavePersonDetails = savePersonDetails

savePersonDetails = (event) => {
	let person = persons[personDetailsPersonId]

	if(person){
		person.contacts = readPersonContactRows()

		sanitizeContacts(person)
	}

	originalSavePersonDetails(event)
}

// Phone numbers are searched by their digits as well, so 0412345678 finds 0412 345 678, the other types are searched as typed, the hashtag words of the tag search are not looked for here
function isContactMatchingTerm(contact, term) {
	let valueText = contact.value.toLowerCase()

	if(valueText.includes(term)){
		return true
	}

	if((contact.type == `phone` || contact.type == `other`) && /^[\d()+.\-]+$/.test(term) && term.replace(/\D/g, ``).length >= 3){
		return valueText.replace(/\D/g, ``).includes(term.replace(/\D/g, ``))
	}

	return false
}

// A person is found by an active contact, a word is satisfied by the name or by a contact, so a name and a part of a number can be typed together, and at least one word has to come from a contact, a person who is found by name already keeps the place in the list and only gets the contacts that matched, the past contacts are not searched, only the main search box looks here, the dialogs of relations keep their own matching
let previousFindPersonMatchesForContacts = findPersonMatches

findPersonMatches = (terms) => {
	let matches = previousFindPersonMatchesForContacts(terms)

	if(!isMainSearchQuery(terms) || terms.some((term) => term.startsWith(`#`))){
		return matches
	}

	let matchedIds = new Set(matches.map((match) => `${match.id}`))
	let extraMatches = []

	for(let [id, person] of Object.entries(persons)){
		let activeContacts = getContactEntries(person, false)

		if(activeContacts.length == 0){
			continue
		}

		let matchedContacts = activeContacts.filter((contact) => terms.some((term) => isContactMatchingTerm(contact, term)))

		if(matchedContacts.length == 0){
			continue
		}

		if(matchedIds.has(id)){
			let existingMatch = matches.find((match) => `${match.id}` == id)

			existingMatch.matchedContacts = matchedContacts

			continue
		}

		let preferredName = getPreferredName(person)
		let nameTexts = [preferredName, ...(person.names?.variants ?? [])].map((name) => formatNameSearchText(name).toLowerCase())
		let isEveryTermFound = terms.every((term) => nameTexts.some((nameText) => nameText.includes(term)) || activeContacts.some((contact) => isContactMatchingTerm(contact, term)))

		if(!isEveryTermFound){
			continue
		}

		extraMatches.push({
			id : id,
			text : formatNameTextWithBirth(preferredName),
			isPreferred : true,
			label : getNameLabel(person),
			matchedTags : [],
			matchedContacts : matchedContacts
		})
	}

	return [...matches, ...extraMatches].sort((firstMatch, secondMatch) => firstMatch.text.localeCompare(secondMatch.text))
}

// The contacts that matched are lines of their own at the bottom of the result, in the muted small style of the kind line, with the typed words marked, a result with no matching contact is drawn exactly as before
let previousBuildSearchResultHtmlForContacts = buildSearchResultHtml

buildSearchResultHtml = (match, terms) => {
	let resultHtml = previousBuildSearchResultHtmlForContacts(match, terms)

	if(!match.matchedContacts || match.matchedContacts.length == 0){
		return resultHtml
	}

	let contactsHtml = match.matchedContacts
		.map((contact) => `<div class="contactMatch">${buildContactIconHtml(contact.type)}<span class="value">${buildHighlightHtml(contact.value, terms)}</span></div>`)
		.join(``)

	return resultHtml.replace(/<\/div>$/, `${contactsHtml}</div>`)
}

// An import and the start clean the contacts of every person first, so a hand-edited file can not break the page
let originalApplyImportForContacts = applyImport

applyImport = (data) => {
	Object.values(data.persons).forEach(sanitizeContacts)

	originalApplyImportForContacts(data)
}

let originalStartAppForContacts = startApp

startApp = () => {
	Object.values(persons).forEach(sanitizeContacts)

	originalStartAppForContacts()
}
