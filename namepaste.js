// Names pasted from other sites, such as Lucy Gwendoline HAYWARD with 1877\u20131949 on the next line, are read into a name in the right case, the years of birth and death, and a gender when the family name makes it clear, the same reading is used by the new person dialog, by the boxes of the relations dialog that create a person, and by the search of the relations dialog

// The small words that stay in lower case between the given names and the family name, and belong to the family name when they are right in front of it
let nameParticles = new Set([`van`, `von`, `der`, `den`, `de`, `la`, `le`, `du`, `af`])

// Names that start with Mac but where the rest is no name of its own, so they are not written MacHado
let macExceptions = new Set([`machado`, `macedo`, `maceda`, `macias`, `machin`, `mackey`, `mackie`, `mackay`])

// The endings of a family name that say a gender without doubt, patronymics mostly, checked in lower case, the o with an accent is written as a unicode escape
let genderNameSuffixes = {
	female : [`datter`, `d\u00f3ttir`, `dottir`, `ovna`, `evna`, `skaya`],
	male : [`sen`, `son`, `sson`, `ovich`, `evich`, `ski`]
}

// A span of years at the end of a text, 1877\u20131949, 1877-1949, 1877\u20131949 in brackets, 1877\u2013 or 1877-, with any spaces or none around the dash, a span with only a death year or a single year is not read, because a lone year can be anything
let lifespanPattern = /\s*\(?\s*(\d{4})\s*[\u2013\u2014\u2212-]\s*(\d{4})?\s*\)?\s*$/

let upperFirstLetter = (text) => text.charAt(0).toUpperCase() + text.slice(1)

// One piece of a name without hyphen or apostrophe, Mc and Mac get a capital after them
let capitalizeNamePiece = (piece) => {
	if(/^mc.{2,}/.test(piece)){
		return `Mc${upperFirstLetter(piece.slice(2))}`
	}

	if(/^mac.{4,}/.test(piece) && !macExceptions.has(piece)){
		return `Mac${upperFirstLetter(piece.slice(3))}`
	}

	return upperFirstLetter(piece)
}

// A word that was written in capitals, hyphenated names and names with an apostrophe get a capital for every part, O'CONNOR is O'Connor and SMITH-JONES is Smith-Jones
let capitalizeNameWord = (word) => word
	.toLowerCase()
	.split(`-`)
	.map((hyphenPart) => hyphenPart.split(/(['\u2019])/).map((piece) => /['\u2019]/.test(piece) ? piece : capitalizeNamePiece(piece)).join(``))
	.join(`-`)

// Only words in capitals are changed, a name that already has lower case letters, an initial and a roman numeral are left as they are
let isAllCapitalsWord = (word) => word.replace(/[^\p{L}]/gu, ``).length >= 2 && word === word.toUpperCase() && !/^[IVX]+$/.test(word)

let normalizeNameWord = (word) => isAllCapitalsWord(word) ? capitalizeNameWord(word) : word

// The index of the first word of the family name, which is the last word with the small words right in front of it, a small word at the very start is a given name, so there is always something before the family name
let getFamilyNameStartIndex = (words) => {
	let startIndex = words.length - 1

	while(startIndex > 1 && nameParticles.has(words[startIndex - 1].toLowerCase())){
		startIndex--
	}

	return startIndex
}

// Gender only follows from an ending that cannot be mistaken, a family name without one gives nothing
let inferGenderFromFamilyName = (familyName) => {
	let lowerName = `${familyName ?? ``}`.normalize(`NFC`).toLowerCase().split(`-`).at(-1)

	for(let [gender, suffixes] of Object.entries(genderNameSuffixes)){
		if(suffixes.some((suffix) => lowerName.endsWith(suffix))){
			return gender
		}
	}

	return null
}

// The text of a name, in one or several lines, is read into the given names, the family name, the years and the gender, the years are cut off the end of the text and the rest is the name, the answer also says whether a span of years was found and how many words the name has
function parseNameAndLifespan(text) {
	let joinedText = `${text}`.replace(/\s*[\r\n]+\s*/g, ` `).replace(/\s+/g, ` `).trim()
	let lifespanMatch = joinedText.match(lifespanPattern)
	let nameText = lifespanMatch ? joinedText.slice(0, lifespanMatch.index).trim() : joinedText
	let words = nameText.split(` `).filter((word) => word != ``).map(normalizeNameWord)
	let familyStartIndex = words.length > 1 ? getFamilyNameStartIndex(words) : words.length

	// The small words between the given names and the family name are written in lower case
	for(let index = 1; index < words.length - 1; index++){
		if(nameParticles.has(words[index].toLowerCase())){
			words[index] = words[index].toLowerCase()
		}
	}

	let firstName = words.slice(0, familyStartIndex).join(` `)
	let lastName = words.slice(familyStartIndex).join(` `)

	return {
		name : words.join(` `),
		firstName : firstName,
		lastName : lastName,
		birthYear : lifespanMatch ? lifespanMatch[1] : ``,
		deathYear : lifespanMatch?.[2] ?? ``,
		gender : inferGenderFromFamilyName(lastName),
		wordCount : words.length,
		hasLifespan : lifespanMatch !== null
	}
}

// A search text without a span of years at the end, so years that were copied along never stop a person from being found
let stripLifespanFromSearchText = (text) => `${text}`.replace(lifespanPattern, ``)

// Every search of the page is split into words in one place, so the search of the toolbar and of the relations dialog both ignore the years, and both already ignore upper and lower case
let originalSplitSearchTerms = splitSearchTerms

splitSearchTerms = (text) => originalSplitSearchTerms(stripLifespanFromSearchText(text))

// A person who is made from the words of the search of the relations dialog gets the name in the right case, the years and the gender that the words gave, all of it shows in the boxes of the panel that opens, ready to be saved
let originalGetNewPersonFromText = getNewPersonFromText

getNewPersonFromText = (text) => {
	let pendingPerson = originalGetNewPersonFromText(text)
	let parsed = parseNameAndLifespan(text)

	if(parsed.name == ``){
		return pendingPerson
	}

	pendingPerson.firstName = parsed.firstName || null
	pendingPerson.lastName = parsed.lastName || null
	pendingPerson.gender = parsed.gender

	if(parsed.birthYear != ``){
		pendingPerson.birth = {
			day : ``,
			month : ``,
			year : parsed.birthYear
		}
	}

	if(parsed.deathYear != ``){
		pendingPerson.death = {
			day : ``,
			month : ``,
			year : parsed.deathYear
		}
	}

	return pendingPerson
}

// Puts what was read into the boxes of a form that creates a person, the years are written when the text had them, and the gender only when none is chosen yet, the form is told that it changed, so what depends on the boxes is drawn again
function fillPersonCreateFormFromName(prefix, parsed) {
	document.getElementById(`${prefix}First`).value = parsed.firstName
	document.getElementById(`${prefix}Last`).value = parsed.lastName

	if(parsed.birthYear != ``){
		document.getElementById(`${prefix}BirthYear`).value = parsed.birthYear
	}

	if(parsed.deathYear != ``){
		document.getElementById(`${prefix}DeathYear`).value = parsed.deathYear
	}

	let genderElement = document.getElementById(`${prefix}Gender`)

	if(parsed.gender && (genderElement.value == `` || genderElement.value == `unknown`)){
		genderElement.value = parsed.gender

		document.getElementById(`${prefix}GenderChoices`).innerHTML = buildPersonCreateGenderHtml(prefix, parsed.gender)
	}

	document.getElementById(`${prefix}First`).dispatchEvent(new Event(`input`, { bubbles : true }))
}

// A paste into a box that creates a person is read when the text is a whole name, has more than one line or has years, a single word or a name pasted into the family name box is pasted as usual, a paste into the two search boxes of the relations dialog only has its line breaks turned into spaces, because a box of one line would otherwise join the name and the years into one word
document.addEventListener(`paste`, (event) => {
	let inputElement = event.target

	if(!(inputElement instanceof HTMLInputElement)){
		return
	}

	let pastedText = event.clipboardData?.getData(`text`) ?? ``

	if(inputElement.id == `addRelationSearch` || inputElement.id == `addCoParentSearch`){
		if(/[\r\n]/.test(pastedText.trim())){
			event.preventDefault()

			inputElement.setRangeText(pastedText.trim().replace(/\s*[\r\n]+\s*/g, ` `), inputElement.selectionStart, inputElement.selectionEnd, `end`)
			inputElement.dispatchEvent(new Event(`input`, { bubbles : true }))
		}

		return
	}

	let boxMatch = inputElement.id.match(/^(newPerson|addTargetNew|addCoParentNew)(First|Last)$/)

	if(!boxMatch){
		return
	}

	let parsed = parseNameAndLifespan(pastedText)
	let hasLineBreak = /[\r\n]/.test(pastedText.trim())

	if(parsed.name == `` || !(hasLineBreak || parsed.hasLifespan || (boxMatch[2] == `First` && parsed.wordCount > 1))){
		return
	}

	event.preventDefault()

	fillPersonCreateFormFromName(boxMatch[1], parsed)
}, true)

// A name that was typed and not pasted is read when the new person dialog is saved, only the years and the capitals are looked at, each box on its own, so the split between the given names and the family name that was typed is never changed
document.addEventListener(`submit`, (event) => {
	if(!event.target.closest?.(`#newPersonDialog`)){
		return
	}

	let hasChanged = false
	let birthYear = ``
	let deathYear = ``

	for(let suffix of [`First`, `Last`]){
		let inputElement = document.getElementById(`newPerson${suffix}`)
		let lifespanMatch = inputElement.value.match(lifespanPattern)
		let nameText = lifespanMatch ? inputElement.value.slice(0, lifespanMatch.index).trim() : inputElement.value
		let normalizedText = nameText.split(` `).map(normalizeNameWord).join(` `)

		if(lifespanMatch){
			birthYear = lifespanMatch[1]
			deathYear = lifespanMatch[2] ?? ``
		}

		if(lifespanMatch || normalizedText != nameText){
			hasChanged = true
			inputElement.value = normalizedText
		}
	}

	if(!hasChanged){
		return
	}

	if(birthYear != ``){
		document.getElementById(`newPersonBirthYear`).value = birthYear
	}

	if(deathYear != ``){
		document.getElementById(`newPersonDeathYear`).value = deathYear
	}

	let genderElement = document.getElementById(`newPersonGender`)
	let inferredGender = inferGenderFromFamilyName(document.getElementById(`newPersonLast`).value)

	if(inferredGender && (genderElement.value == `` || genderElement.value == `unknown`)){
		genderElement.value = inferredGender
	}
}, true)
