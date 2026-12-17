// The Research Queue, a list of links and reminders that are looked at later, so they do not have to stay open as tabs, the newest item is first, an item is { text, isLink, isVisited, addedAt }, the queue is kept in localStorage, so it survives a refresh of the page, and it is part of the export file and comes back with an import
let researchQueueStorageKey = `researchQueue`
let researchQueue = []

// Only an address that starts with http:// or https:// and has no spaces is a link, everything else is a reminder in plain text
let isResearchLink = (text) => /^https?:\/\/\S+$/i.test(text)

// The queue of a file or of the browser is made safe, anything that is not a list is an empty queue, an item without text is dropped, whether an item is a link is worked out from its text again, and a missing or invalid time is the time of now
let sanitizeResearchQueue = (rawQueue) => (Array.isArray(rawQueue) ? rawQueue : [])
	.filter((rawItem) => isPlainObject(rawItem) && typeof rawItem.text == `string` && rawItem.text.trim() != ``)
	.map((rawItem) => {
		let addedDate = new Date(rawItem.addedAt)

		return {
			text : rawItem.text.trim(),
			isLink : isResearchLink(rawItem.text.trim()),
			isVisited : rawItem.isVisited === true,
			addedAt : Number.isNaN(addedDate.getTime()) ? new Date().toISOString() : addedDate.toISOString()
		}
	})

let loadResearchQueue = () => {
	try {
		return sanitizeResearchQueue(JSON.parse(localStorage.getItem(researchQueueStorageKey)))
	} catch {
		return []
	}
}

// A browser that has no room left must not stop the page from working, the queue is then only kept until the page is closed
let saveResearchQueue = () => {
	try {
		localStorage.setItem(researchQueueStorageKey, JSON.stringify(researchQueue))
	} catch {}
}

// The most recently added link that has not been visited, the queue is newest first, so it is the first one, a reminder in plain text is never opened
let getLatestUnvisitedResearchIndex = () => researchQueue.findIndex((item) => item.isLink && !item.isVisited)

// The count on the toolbar button is every item that is not visited, the quick open button is only on while there is a link to open, and the list of the dialog is drawn again when it is open
function renderResearchQueue() {
	let unvisitedCount = researchQueue.filter((item) => !item.isVisited).length
	let badgeElement = document.getElementById(`researchBadge`)

	badgeElement.textContent = unvisitedCount > 99 ? `99+` : `${unvisitedCount}`
	badgeElement.hidden = unvisitedCount == 0

	document.getElementById(`researchQuickOpen`).disabled = getLatestUnvisitedResearchIndex() == -1

	renderResearchList()
}

// Newest first, a link is a real link that opens in a new tab and counts as visited, a reminder is plain text, the round button on the left of a row marks it visited or not visited by hand, and the cross removes it
function renderResearchList() {
	let listElement = document.getElementById(`researchList`)

	if(researchQueue.length == 0){
		listElement.innerHTML = `<div class="none">Nothing in the queue.</div>`

		return
	}

	listElement.innerHTML = researchQueue.map((item, index) => {
		let textHtml = item.isLink
			? `<a href="${escapeHtml(item.text)}" target="_blank" rel="noopener noreferrer" onclick="markResearchVisited(${index})">${escapeHtml(item.text)}</a>`
			: `<span>${escapeHtml(item.text)}</span>`
		let visitedTitle = item.isVisited ? `Mark as not visited` : `Mark as visited`

		return `<div class="entry${item.isVisited ? ` visited` : ``}"><button type="button" class="visitedToggle" title="${visitedTitle}" aria-label="${visitedTitle}" aria-pressed="${item.isVisited}" onclick="toggleResearchVisited(${index})">${item.isVisited ? `\u2713` : ``}</button><div class="text">${textHtml}</div><span class="kind">${item.isLink ? `Link` : `Note`}${item.isVisited ? ` \u00b7 Visited` : ``}</span><button type="button" class="remove" title="Remove" aria-label="Remove" onclick="removeResearchItem(${index})">\u00d7</button></div>`
	}).join(``)
}

// A link is opened with an address element that has the same attributes as the links of the page, so the new tab has no way back to this one
function openResearchLink(url) {
	let linkElement = document.createElement(`a`)

	linkElement.href = url
	linkElement.target = `_blank`
	linkElement.rel = `noopener noreferrer`

	linkElement.click()
}

// The text is added to the top of the queue, as not visited, and nothing is added for an empty text
function addResearchItem(text) {
	let trimmedText = text.trim()

	if(trimmedText == ``){
		return false
	}

	researchQueue.unshift({
		text : trimmedText,
		isLink : isResearchLink(trimmedText),
		isVisited : false,
		addedAt : new Date().toISOString()
	})

	saveResearchQueue()
	renderResearchQueue()

	return true
}

// Opens the newest link that was not visited, marks it as visited, and the button is off when there is none
function quickOpenResearchLink() {
	let index = getLatestUnvisitedResearchIndex()

	if(index == -1){
		return
	}

	researchQueue[index].isVisited = true

	saveResearchQueue()
	openResearchLink(researchQueue[index].text)
	renderResearchQueue()
}

// A click on a link of the dialog opens it in a new tab by itself, the list is drawn again after that click is done, because taking the link out of the page in the middle of the click can stop the tab from opening
function markResearchVisited(index) {
	if(!researchQueue[index]){
		return
	}

	researchQueue[index].isVisited = true

	saveResearchQueue()
	setTimeout(renderResearchQueue, 0)
}

function toggleResearchVisited(index) {
	if(!researchQueue[index]){
		return
	}

	researchQueue[index].isVisited = !researchQueue[index].isVisited

	saveResearchQueue()
	renderResearchQueue()
}

function removeResearchItem(index) {
	researchQueue.splice(index, 1)

	saveResearchQueue()
	renderResearchQueue()
}

function clearVisitedResearch() {
	researchQueue = researchQueue.filter((item) => !item.isVisited)

	saveResearchQueue()
	renderResearchQueue()
}

function clearAllResearch() {
	if(researchQueue.length == 0 || !window.confirm(`Remove all ${describeCount(researchQueue.length, `item`, `items`)} from the Research Queue?`)){
		return
	}

	researchQueue = []

	saveResearchQueue()
	renderResearchQueue()
}

// The toolbar button opens the strip under the toolbar and puts the cursor in it, pressing it again closes the strip
function toggleResearchStrip() {
	let stripElement = document.getElementById(`researchStrip`)

	stripElement.hidden = !stripElement.hidden

	document.getElementById(`researchButton`).classList.toggle(`open`, !stripElement.hidden)

	if(!stripElement.hidden){
		document.getElementById(`researchStripInput`).focus()
	}
}

// Enter adds what was typed or pasted and empties the box at once, ready for the next one, Escape closes the strip
function handleResearchStripKey(event) {
	if(event.key == `Escape`){
		toggleResearchStrip()

		return
	}

	if(event.key != `Enter`){
		return
	}

	event.preventDefault()

	let inputElement = event.target

	if(addResearchItem(inputElement.value)){
		inputElement.value = ``
	}
}

function openResearchDialog() {
	renderResearchQueue()

	document.getElementById(`researchDialog`).showModal()
	document.getElementById(`researchDialogInput`).focus()
}

function closeResearchDialog() {
	document.getElementById(`researchDialog`).close()
}

function addResearchFromDialog(event) {
	event.preventDefault()

	let inputElement = document.getElementById(`researchDialogInput`)

	if(addResearchItem(inputElement.value)){
		inputElement.value = ``
	}

	inputElement.focus()
}

// The queue is part of the export file, in the list of items as it is kept, so the file stays readable by hand
let originalBuildExportDataForResearch = buildExportData

buildExportData = () => ({
	...originalBuildExportDataForResearch(),
	researchQueue : researchQueue.map((item) => ({ ...item }))
})

// A file that was made before the queue existed has none, so the queue is empty after importing it, the field is read from the file again when the reader of the page does not pass it on, which only a plain JSON file can give
let originalReadImportSourceForResearch = readImportSource

readImportSource = async (file) => {
	let data = await originalReadImportSourceForResearch(file)

	if(isPlainObject(data) && data.researchQueue === undefined && /\.json$/i.test(file.name)){
		try {
			data.researchQueue = JSON.parse(await file.text()).researchQueue
		} catch {}
	}

	return data
}

let originalApplyImportForResearch = applyImport

applyImport = (data) => {
	originalApplyImportForResearch(data)

	researchQueue = sanitizeResearchQueue(data.researchQueue)

	saveResearchQueue()
	renderResearchQueue()
}

researchQueue = loadResearchQueue()

renderResearchQueue()
