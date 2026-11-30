// One text box for a note or a source, with the @mention list and the quick create of a person, it is made once for the note of a person and for the source of a relation, a place and a life event, this file is read after tags.js, whose helpers read and show the text, the text of a box is kept the way it is saved, with a mention as the token @[id|name], but it is shown as @Name while it is typed, this is done by giving the box its own value property, so the code of every dialog keeps reading and writing box.value as before and never sees a token on screen, nor a name in the data

let sourceEditors = new WeakMap()
let textareaValueDescriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, `value`)

// The box that a person is being created for, null when none is
let activeSourceEditor = null

// What is really in the box, the names that the person sees
function getDraftSourceText(editor) {
	return textareaValueDescriptor.get.call(editor.textareaElement)
}

// Remembers a mention of the box and answers the text that stands for it, when another person already has the same text a number is added so every text stands for one person only
function registerSourceMention(editor, personId) {
	let numericId = Number(personId)
	let label = formatMentionName(persons[numericId])
	let text = `@${label}`

	if(editor.mentions.some((mention) => mention.text == text && mention.personId != numericId)){
		text = `@${label} (#${numericId})`
	}

	if(!editor.mentions.some((mention) => mention.text == text)){
		editor.mentions.push({
			personId : numericId,
			text : text
		})
	}

	return text
}

// Tokens become names, a token of a person who was deleted becomes plain text with the last known name
function convertSourceToDraft(editor, storedText) {
	editor.mentions = []

	return storedText.replace(/@\[(\d+)(?:\|([^\]]*))?\]/g, (token, personId, cachedLabel) => persons[Number(personId)] ? registerSourceMention(editor, personId) : `@${cachedLabel || `Unknown person`}`)
}

// Names that were chosen from the list become tokens again, the longest text goes first so a short name never takes a piece of a longer one, and a name only counts when no letter or digit follows it
function convertDraftToSource(editor, draftText) {
	let storedText = draftText.replace(/\r\n/g, `\n`)

	for(let mention of [...editor.mentions].sort((firstMention, secondMention) => secondMention.text.length - firstMention.text.length)){
		let person = persons[mention.personId]

		if(!person){
			continue
		}

		storedText = storedText.replace(new RegExp(`${escapeRegularExpression(mention.text)}(?![\\p{L}\\p{N}])`, `gu`), () => `@[${mention.personId}|${formatMentionName(person)}]`)
	}

	return storedText
}

// An @ that starts the text or follows a space or punctuation, with the text up to the cursor after it, opens the list, an @ that is part of a mention that is already in the box does not
function findSourceMentionTrigger(editor) {
	let draftText = getDraftSourceText(editor)
	let caretIndex = editor.textareaElement.selectionStart
	let match = /(^|[\s(\[{"'.,;:!?\-])@([^\n@\[\]]{0,40})$/.exec(draftText.slice(0, caretIndex))

	if(!match){
		return null
	}

	let startIndex = match.index + match[1].length

	if(editor.mentions.some((mention) => draftText.startsWith(mention.text, startIndex) && caretIndex >= startIndex + mention.text.length)){
		return null
	}

	return {
		startIndex : startIndex,
		endIndex : caretIndex,
		queryText : match[2]
	}
}

function hideSourceMentionSuggestions(editor) {
	editor.suggestionsElement.innerHTML = ``
	editor.suggestionsElement.hidden = true
	editor.range = null
}

// Draws the list again from the text before the cursor, the last row creates a new person from what was typed, and the list closes when there is no @ to follow or it was dismissed with Escape
function updateSourceMentionSuggestions(editor) {
	let range = findSourceMentionTrigger(editor)

	if(!range || range.startIndex === editor.dismissedStart){
		if(!range){
			editor.dismissedStart = null
		}

		hideSourceMentionSuggestions(editor)

		return
	}

	editor.range = range
	editor.matches = findMentionMatches(range.queryText)
	editor.index = Math.min(editor.index, editor.matches.length)

	let rowsHtml = editor.matches
		.map((match, index) => `<div class="mentionRow${index == editor.index ? ` selected` : ``}" data-row-index="${index}"><span class="mentionName">${escapeHtml(match.label)}${match.birthNameCueHtml}</span><span class="cue">${escapeHtml(match.cueText)}</span></div>`)
		.join(``)
	let typedText = range.queryText.trim()

	editor.suggestionsElement.innerHTML = `${rowsHtml}<div class="mentionRow create${editor.index == editor.matches.length ? ` selected` : ``}" data-row-index="${editor.matches.length}"><span class="mentionName">+ Create new person${typedText == `` ? `` : ` \u201c${escapeHtml(typedText)}\u201d`}\u2026</span></div>`
	editor.suggestionsElement.hidden = false
}

// Puts @Name in the place of the typed @text and a space after it, with the cursor behind it, the input event is sent so the dialog that holds the box notices the change
function insertSourceMention(editor, personId, range) {
	let draftText = getDraftSourceText(editor)
	let insertedText = `${registerSourceMention(editor, personId)} `
	let textBefore = draftText.slice(0, range.startIndex)
	let caretIndex = textBefore.length + insertedText.length

	textareaValueDescriptor.set.call(editor.textareaElement, `${textBefore}${insertedText}${draftText.slice(range.endIndex)}`)

	hideSourceMentionSuggestions(editor)

	editor.textareaElement.focus()
	editor.textareaElement.setSelectionRange(caretIndex, caretIndex)
	editor.textareaElement.dispatchEvent(new Event(`input`, {
		bubbles : true
	}))
}

function chooseSourceMention(editor, index) {
	if(index >= editor.matches.length){
		startSourceMentionCreate(editor)

		return
	}

	insertSourceMention(editor, editor.matches[index].personId, editor.range)
}

// The new person dialog opens on top of the dialog of the box with what was typed after the @ split on the last space into a given and a family name, the dialog below keeps everything that was typed in it
function startSourceMentionCreate(editor) {
	let typedText = editor.range.queryText.trim()
	let lastSpaceIndex = typedText.lastIndexOf(` `)

	editor.createRange = {
		...editor.range
	}
	activeSourceEditor = editor

	hideSourceMentionSuggestions(editor)
	addPerson()

	if(typedText != ``){
		document.getElementById(`newPersonFirst`).value = lastSpaceIndex == -1 ? typedText : typedText.slice(0, lastSpaceIndex)
		document.getElementById(`newPersonLast`).value = lastSpaceIndex == -1 ? `` : typedText.slice(lastSpaceIndex + 1)

		updatePersonCreateForm(`newPerson`)
	}
}

// While the list is open the arrows move through it, Enter and Tab choose the row, and Escape closes the list only, not the dialog
function handleSourceKey(editor, event) {
	if(editor.range === null){
		return
	}

	if(event.key == `ArrowDown` || event.key == `ArrowUp`){
		event.preventDefault()

		editor.index = (editor.index + (event.key == `ArrowDown` ? 1 : -1) + editor.matches.length + 1) % (editor.matches.length + 1)

		updateSourceMentionSuggestions(editor)
	} else if(event.key == `Enter` || event.key == `Tab`){
		event.preventDefault()

		chooseSourceMention(editor, editor.index)
	} else if(event.key == `Escape`){
		event.preventDefault()
		event.stopPropagation()

		editor.dismissedStart = editor.range.startIndex

		hideSourceMentionSuggestions(editor)
	}
}

// Makes a text box a source box, the list is drawn in suggestionsElement, which is the box that is given, or a new one right under the text box
function attachSourceMentions(textareaElement, suggestionsElement = null) {
	if(!textareaElement || textareaElement.tagName != `TEXTAREA` || sourceEditors.has(textareaElement)){
		return
	}

	let listElement = suggestionsElement

	if(!listElement){
		listElement = document.createElement(`div`)
		listElement.className = `mentionSuggestions inline`
		listElement.hidden = true

		textareaElement.insertAdjacentElement(`afterend`, listElement)
	}

	let editor = {
		textareaElement : textareaElement,
		suggestionsElement : listElement,
		mentions : [],
		matches : [],
		index : 0,
		range : null,
		createRange : null,
		dismissedStart : null
	}

	sourceEditors.set(textareaElement, editor)

	Object.defineProperty(textareaElement, `value`, {
		configurable : true,
		get : () => convertDraftToSource(editor, getDraftSourceText(editor)),
		set : (storedText) => textareaValueDescriptor.set.call(textareaElement, convertSourceToDraft(editor, `${storedText ?? ``}`))
	})

	// The mouse is kept from taking the focus when it presses on the list, so a click on a row still reaches the row
	listElement.addEventListener(`mousedown`, (event) => event.preventDefault())
	listElement.addEventListener(`click`, (event) => {
		let rowElement = event.target.closest(`.mentionRow`)

		if(rowElement){
			chooseSourceMention(editor, Number(rowElement.dataset.rowIndex))
		}
	})

	textareaElement.addEventListener(`input`, () => {
		editor.index = 0

		updateSourceMentionSuggestions(editor)
	})
	textareaElement.addEventListener(`keydown`, (event) => handleSourceKey(editor, event))
	textareaElement.addEventListener(`keyup`, (event) => {
		if([`ArrowLeft`, `ArrowRight`, `Home`, `End`].includes(event.key)){
			editor.index = 0

			updateSourceMentionSuggestions(editor)
		}
	})
	textareaElement.addEventListener(`click`, () => updateSourceMentionSuggestions(editor))
	textareaElement.addEventListener(`blur`, () => hideSourceMentionSuggestions(editor))
}

// Saving a person that was started from a source box makes the person like the normal dialog does, but stays on the dialog of the box and puts the mention in the text instead of opening the new person
let originalSaveNewPerson = saveNewPerson

saveNewPerson = (event) => {
	if(activeSourceEditor === null){
		originalSaveNewPerson(event)

		return
	}

	event.preventDefault()

	newPersonDraft = readPersonCreateState(`newPerson`)

	let issue = getPersonCreateIssue(newPersonDraft)

	if(issue != ``){
		showPersonCreateIssue(`newPerson`, issue)

		return
	}

	let newId = createPersonRecord(newPersonDraft)
	let editor = activeSourceEditor

	saveData()

	activeSourceEditor = null

	closeNewPerson()
	insertSourceMention(editor, newId, editor.createRange)
}

// Cancelling or closing the new person dialog gives the cursor back to the box
document.getElementById(`newPersonDialog`).addEventListener(`close`, () => {
	if(activeSourceEditor !== null){
		let editor = activeSourceEditor

		activeSourceEditor = null

		editor.textareaElement.focus()
	}
})

// A source field is a list of boxes, one source in each, as soon as the last box has text another empty box is added under it, so every source of an item is a box of its own, the box that is in the page stays the first box, and its value is the whole list, the sources joined with a line of three dashes, which is also how the list is saved, so the dialogs keep reading and writing one text, a box that is emptied is removed when it loses the focus, and the last box is always the empty one, a source list is made for the sources of names, dates, gender, relations, places and life events, the note of a person is one text
let sourceSeparator = `\n---\n`

function getSourceSegment(editor) {
	return convertDraftToSource(editor, getDraftSourceText(editor))
}

// Two sources are the same source when they are the same text apart from the case, the spaces and a slash at the end, so the same link is never listed twice
function normalizeSourceKey(sourceText) {
	return sourceText.trim().toLowerCase().replace(/\s+/g, ` `).replace(/\/+$/, ``)
}

// A box is a repeat when a box before it holds the same source, it is marked at once, it is left out of the saved text, and it is removed when the cursor leaves it
function isSourceBoxRepeat(list, index) {
	let sourceKey = normalizeSourceKey(getSourceSegment(list.editors[index]))

	return sourceKey != `` && list.editors.slice(0, index).some((editor) => normalizeSourceKey(getSourceSegment(editor)) == sourceKey)
}

function markRepeatedSources(list) {
	list.editors.forEach((editor, index) => {
		let isRepeat = isSourceBoxRepeat(list, index)

		editor.textareaElement.classList.toggle(`repeat`, isRepeat)
		editor.textareaElement.title = isRepeat ? `This source is already listed, it will not be kept` : ``
	})
}

// Makes the list end with exactly one empty box, a box is added when the last one has text, and empty boxes after the first empty one are removed
function refreshSourceList(list) {
	if(getSourceSegment(list.editors.at(-1)).trim() != ``){
		createSourceBox(list)
	}

	while(list.editors.length > 1 && getSourceSegment(list.editors.at(-1)).trim() == `` && getSourceSegment(list.editors.at(-2)).trim() == `` && document.activeElement !== list.editors.at(-1).textareaElement){
		removeSourceBox(list, list.editors.length - 1)
	}

	markRepeatedSources(list)
}

function removeSourceBox(list, index) {
	let editor = list.editors[index]

	editor.textareaElement.remove()
	editor.suggestionsElement.remove()

	list.editors.splice(index, 1)
}

// An empty box in the middle of the list is taken away when the cursor leaves it
function trimSourceList(list) {
	for(let index = list.editors.length - 1; index > 0; index--){
		let isLastBox = index == list.editors.length - 1
		let isEmpty = getSourceSegment(list.editors[index]).trim() == ``

		if(((isEmpty && !isLastBox) || (!isEmpty && isSourceBoxRepeat(list, index))) && document.activeElement !== list.editors[index].textareaElement){
			removeSourceBox(list, index)
		}
	}

	refreshSourceList(list)
}

function createSourceBox(list) {
	let boxElement = document.createElement(`textarea`)

	boxElement.rows = 2
	boxElement.placeholder = `Another source (optional)`
	boxElement.autocomplete = `off`
	boxElement.disabled = list.primaryElement.disabled

	list.editors.at(-1).suggestionsElement.insertAdjacentElement(`afterend`, boxElement)

	attachSourceMentions(boxElement)

	list.editors.push(sourceEditors.get(boxElement))

	boxElement.addEventListener(`input`, () => refreshSourceList(list))
	boxElement.addEventListener(`blur`, () => trimSourceList(list))
}

// Fills the boxes from a saved text, one box for each source and an empty one at the end
function setSourceList(list, storedText) {
	let segments = storedText.trim() == `` ? [``] : storedText.split(/\r?\n---\r?\n/).filter((segment, index, allSegments) => allSegments.findIndex((otherSegment) => normalizeSourceKey(otherSegment) == normalizeSourceKey(segment)) == index)

	while(list.editors.length > segments.length){
		removeSourceBox(list, list.editors.length - 1)
	}

	while(list.editors.length < segments.length){
		createSourceBox(list)
	}

	segments.forEach((segment, index) => {
		textareaValueDescriptor.set.call(list.editors[index].textareaElement, convertSourceToDraft(list.editors[index], segment))
	})

	refreshSourceList(list)
}

function attachSourceList(primaryElement) {
	if(!primaryElement || primaryElement.tagName != `TEXTAREA`){
		return
	}

	attachSourceMentions(primaryElement)

	let list = {
		primaryElement : primaryElement,
		editors : [sourceEditors.get(primaryElement)]
	}

	Object.defineProperty(primaryElement, `value`, {
		configurable : true,
		get : () => list.editors
			.map(getSourceSegment)
			.filter((segment, index, segments) => segment.trim() != `` && segments.findIndex((otherSegment) => normalizeSourceKey(otherSegment) == normalizeSourceKey(segment)) == index)
			.join(sourceSeparator),
		set : (storedText) => setSourceList(list, `${storedText ?? ``}`)
	})

	primaryElement.addEventListener(`input`, () => refreshSourceList(list))

	// The dialog turns the first box off for a source that the page worked out, so the other boxes follow it
	new MutationObserver(() => {
		list.editors.forEach((editor) => {
			editor.textareaElement.disabled = primaryElement.disabled
		})
	}).observe(primaryElement, {
		attributes : true,
		attributeFilter : [`disabled`]
	})
}

// The note of a person is one text, the sources of everything else are lists of boxes
attachSourceMentions(document.getElementById(`personNote`), document.getElementById(`personMentionSuggestions`))
attachSourceList(document.getElementById(`nameNote`))
attachSourceList(document.getElementById(`dateNote`))
attachSourceList(document.getElementById(`genderNote`))
attachSourceList(document.getElementById(`relationsNote`))
attachSourceList(document.getElementById(`placeNote`))
attachSourceList(document.getElementById(`lifeEventNote`))

// The second line of an entry holds the source and nothing else, a mention is a link to the person and a web address is a link to the site, all of it escaped like the note of a person
buildVariantExtraHtml = (variant) => variant.note ? `<span class="extra">${buildNoteHtml(variant.note)}</span>` : ``

// A place of the island, the tooltip is the source as readable text, a native tooltip can not hold a link, so the source is also drawn as a line of the row with its mentions and addresses as links
buildPlaceEntryHtml = (place, index) => {
	let yearsText = getPlaceYearsText(place, ` \u2013 `)
	let titleAttribute = place.note ? ` title="${escapeHtml(getNotePlainText(place.note))}"` : ``

	return `<div class="entry" data-place-index="${index}"${titleAttribute} onclick="openPlaceConnectionsDialog(${escapeHtml(JSON.stringify(place.name))})"><span class="name">${escapeHtml(place.name)}</span><span class="kind">${placeKindLabels[place.kind] ?? placeKindLabels.other}</span>${yearsText == `` ? `` : `<span class="years">${escapeHtml(yearsText)}</span>`}${place.note ? `<span class="source">${buildNoteHtml(place.note)}</span>` : ``}</div>`
}

// No dialog shows link boxes any more, but the code of the dialogs still asks for them, the containers in the page are never shown and always empty, and a container that is not in the page is drawn as nothing and read as an empty list
let originalReadDynamicLinks = readDynamicLinks
let originalRenderDynamicLinks = renderDynamicLinks

readDynamicLinks = (containerId) => document.getElementById(containerId) ? originalReadDynamicLinks(containerId) : []

renderDynamicLinks = (containerId, links, onChange) => {
	if(document.getElementById(containerId)){
		originalRenderDynamicLinks(containerId, links, onChange)
	}
}

// Every source of a person once, whichever record it is on, the names, the birth, the death, the gender, the relations, the places and the life events, a source that is on several records is listed once with every record that holds it, the key is the normalized text, so the same link in different case or with a slash at the end is the same source, and a note that the page worked out itself is not a source
function addPersonSources(sourceMap, noteText, contextText) {
	if(typeof noteText != `string`){
		return
	}

	for(let sourceText of noteText.split(/\r?\n---\r?\n/)){
		let sourceKey = normalizeSourceKey(sourceText)

		if(sourceKey == ``){
			continue
		}

		if(!sourceMap.has(sourceKey)){
			sourceMap.set(sourceKey, {
				text : sourceText.trim(),
				contexts : new Set()
			})
		}

		sourceMap.get(sourceKey).contexts.add(contextText)
	}
}

function collectNodeSources(sourceMap, node, contextText) {
	if(Array.isArray(node)){
		node.forEach((item) => collectNodeSources(sourceMap, item, contextText))

		return
	}

	if(!isPlainObject(node)){
		return
	}

	if(!node.isAutoInferred && !`${node.note}`.includes(`computationally inferred`)){
		addPersonSources(sourceMap, node.note, contextText)
	}

	for(let [key, value] of Object.entries(node)){
		if(key != `note`){
			collectNodeSources(sourceMap, value, contextText)
		}
	}
}

function collectPersonSources(person) {
	let sourceMap = new Map()

	collectNodeSources(sourceMap, person.names, `Name`)
	collectNodeSources(sourceMap, person.birth, `Birth`)
	collectNodeSources(sourceMap, person.death, `Death`)
	collectNodeSources(sourceMap, person.gender, `Gender`)

	for(let [role, entries] of Object.entries(person.relations ?? {})){
		for(let entry of Array.isArray(entries) ? entries : []){
			collectNodeSources(sourceMap, entry, `${relationRoleLabels[role] ?? role} \u00b7 ${getRelationEntryLabel(entry)}`)
		}
	}

	for(let place of person.places ?? []){
		collectNodeSources(sourceMap, place, `Place \u00b7 ${place.name ?? ``}`)
	}

	for(let customEvent of person.customEvents ?? []){
		collectNodeSources(sourceMap, customEvent, `Event \u00b7 ${customEvent.startTitle ?? customEvent.title ?? customEvent.name ?? ``}`)
	}

	return [...sourceMap.values()]
}

// The island under the two columns of the profile, each source drawn like every other source, with the records that hold it in small muted text under it, the island is empty and hidden when the person has no source
function renderSourcesIsland() {
	let islandElement = document.getElementById(`sourcesIsland`)
	let person = persons[activeHistory.at(-1)]

	if(!person || isDirectoryOpen()){
		islandElement.innerHTML = ``

		return
	}

	let sources = collectPersonSources(person)

	islandElement.innerHTML = sources.length == 0 ? `` : `<div class="heading"><span>Sources</span><span class="count">${sources.length}</span></div>${sources.map((source) => `<div class="sourceRow"><div class="sourceText">${buildNoteHtml(source.text)}</div><div class="sourceUsed">${[...source.contexts].map((contextText) => escapeHtml(contextText)).join(` \u00b7 `)}</div></div>`).join(``)}`
}

let previousViewPerson = viewPerson

viewPerson = (...viewArguments) => {
	previousViewPerson(...viewArguments)

	renderSourcesIsland()
}
