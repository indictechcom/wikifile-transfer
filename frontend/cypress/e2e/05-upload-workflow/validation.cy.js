// Tests validation rules and error handling across the 5-step multi-language
// upload workflow introduced in the updated Upload.js.

import { visitHashRoute, selectMuiDropdown } from '../../support/utils';

describe('Upload Workflow: Validations & Errors', () => {
  beforeEach(() => {
    cy.stubAppBoot();
    cy.setAuthState(true);
  });

  it('prevents proceeding when source URL is empty → shows toast error', () => {
    visitHashRoute('/upload');

    // Step 0: attempt to advance without entering any URL
    cy.contains('button', /next/i).click();
    cy.contains('Please enter a valid source URL').should('be.visible');
  });

  it('prevents proceeding when URL lacks /wiki/ path → shows toast error', () => {
    visitHashRoute('/upload');

    // Step 0: enter a URL missing the required /wiki/ segment
    cy.get('#source-url-input').type('https://en.wikipedia.org/invalid/File:Test.jpg');
    cy.contains('button', /next/i).click();
    cy.contains('Please enter a valid source URL').should('be.visible');
  });

  it('prevents proceeding when project and language are not selected → shows toast error', () => {
    // Override preferences with empty project and language so step 1 has nothing pre-selected
    cy.intercept('GET', '**/api/preference', {
      statusCode: 200,
      body: { success: true, data: { project: '', lang: '', skip_upload_selection: false }, error: [] }
    }).as('getPrefsEmpty');
    visitHashRoute('/upload');

    // Step 0: enter a valid URL and advance
    cy.get('#source-url-input').type('https://en.wikipedia.org/wiki/File:Test.jpg');
    cy.contains('button', /next/i).click();

    // Step 1: project and language are empty — attempting to proceed should fail
    cy.contains('button', /next/i).click();
    cy.contains('Please select a valid project and language').should('be.visible');
  });

  it('shows back button only on steps 1 and 2 → hidden on steps 0, 3, and 4', () => {
    cy.stubWikimediaFileCheck(false);
    cy.intercept('GET', '**/api/get_wikitext**', { fixture: 'upload/wikitext-template.json' }).as('getWikiText');
    visitHashRoute('/upload');

    // Step 0: no Back button should be rendered
    cy.contains('button', /back/i).should('not.exist');

    // Advance to Step 1
    cy.get('#source-url-input').type('https://en.wikipedia.org/wiki/File:Test.jpg');
    cy.contains('button', /next/i).click();

    // Step 1: Back button should be visible
    cy.contains('label', /select project/i).should('be.visible');
    cy.contains('button', /back/i).should('be.visible');
    cy.contains('button', /next/i).click();

    // Step 2: Back button should be visible
    cy.contains('label', /Name of the Target file/i).should('be.visible');
    cy.contains('button', /back/i).should('be.visible');
    cy.contains('button', /next/i).click();
    cy.wait('@wikimediaFileCheck');

    // Step 3: Back button should NOT be rendered
    cy.get('textarea').should('be.visible');
    cy.contains('button', /back/i).should('not.exist');
    cy.contains('button', /next/i).click();

    // Step 4: Back button should NOT be rendered
    cy.contains('button', /upload file to target wiki/i).should('be.visible');
    cy.contains('button', /back/i).should('not.exist');
  });

  it('handles server 500 error on upload → shows error on result view', () => {
    cy.intercept('POST', '**/api/upload_multi', {
      statusCode: 500,
      body: { errors: ['Internal server error'] }
    }).as('uploadError');
    cy.stubWikimediaFileCheck(false);
    cy.intercept('GET', '**/api/get_wikitext**', { fixture: 'upload/wikitext-template.json' }).as('getWikiText');
    visitHashRoute('/upload');

    // Step 0: enter URL
    cy.get('#source-url-input').type('https://en.wikipedia.org/wiki/File:Bad.jpg');
    cy.contains('button', /next/i).click();

    // Step 1: defaults pre-populated via preferences (wikipedia, en)
    cy.contains('label', /select project/i).should('be.visible');
    cy.contains('button', /next/i).click();

    // Step 2: target file name auto-populated from URL
    cy.contains('label', /Name of the Target file/i).should('be.visible');
    cy.contains('button', /next/i).click();
    cy.wait('@wikimediaFileCheck');

    // Step 3: template — advance past it
    cy.get('textarea').should('be.visible');
    cy.contains('button', /next/i).click();

    // Step 4: click upload — should trigger the 500 error
    cy.contains('button', /upload file to target wiki/i).click();
    cy.wait('@uploadError');

    // Error should be displayed in the results view
    cy.contains('Internal server error').should('be.visible');
  });

  it('prevents proceeding on step 4 when editArticle is checked but article link is empty → shows toast error', () => {
    cy.stubWikimediaFileCheck(false);
    cy.intercept('GET', '**/api/get_wikitext**', { fixture: 'upload/wikitext-template.json' }).as('getWikiText');
    visitHashRoute('/upload');

    // Step 0: enter a valid URL
    cy.get('#source-url-input').type('https://en.wikipedia.org/wiki/File:Test.jpg');
    cy.contains('button', /next/i).click();

    // Step 1: defaults pre-populated (wikipedia, en)
    cy.contains('label', /select project/i).should('be.visible');
    cy.contains('button', /next/i).click();

    // Step 2: target file name auto-populated
    cy.contains('label', /Name of the Target file/i).should('be.visible');
    cy.contains('button', /next/i).click();
    cy.wait('@wikimediaFileCheck');

    // Step 3: template — advance past it
    cy.get('textarea').should('be.visible');
    cy.contains('button', /next/i).click();

    // Step 4: check Edit Article checkbox but leave article link empty
    cy.get('input[type="checkbox"]').check();
    cy.contains('button', /upload file to target wiki/i).click();

    // Validation error toast for missing article name
    cy.contains('enter-valid-article-name').should('be.visible');
  });

  it('prevents selecting more than 3 languages on step 1 → shows max language toast', () => {
    visitHashRoute('/upload');

    // Step 0: enter a valid URL and advance
    cy.get('#source-url-input').type('https://en.wikipedia.org/wiki/File:Test.jpg');
    cy.contains('button', /next/i).click();

    // Step 1: 'en' is already pre-selected from preferences.
    // Open the Autocomplete and add 3 more languages to exceed the max of 3.
    cy.get('#language-autocomplete').click();
    cy.get('[role="listbox"] [role="option"]').contains('हिन्दी').click();
    // Close to commit selection, then reopen
    cy.get('body').type('{esc}');

    cy.get('#language-autocomplete').click();
    cy.get('[role="listbox"] [role="option"]').contains('বাংলা').click();
    cy.get('body').type('{esc}');

    // Now at 3 languages (en, hi, bn). Adding a 4th should trigger the max error.
    cy.get('#language-autocomplete').click();
    cy.get('[role="listbox"] [role="option"]').contains('தமிழ்').click();
    cy.get('body').type('{esc}');

    // Toast should display the max language error
    cy.contains('You can select a maximum of 3 languages').should('be.visible');
  });

  it('allows selecting mixed-case language code nds-NL in Wikipedia → advances to step 2', () => {
    cy.intercept('GET', '**/api/preference', {
      statusCode: 200,
      body: { success: true, data: { project: 'wikipedia', lang: '', skip_upload_selection: false }, error: [] }
    }).as('getPrefsWikipediaEmptyLang');
    cy.intercept('GET', '**/api/get_wikitext**', { fixture: 'upload/wikitext-template.json' }).as('getWikiText');
    visitHashRoute('/upload');

    // Step 0: enter a valid URL and advance
    cy.get('#source-url-input').type('https://en.wikipedia.org/wiki/File:Test.jpg');
    cy.contains('button', /next/i).click();

    // Step 1: select normalized lowercase option nds-nl (from nds-NL in projects.js)
    cy.get('#language-autocomplete').click().type('nds-nl');
    cy.get('[role="listbox"] [role="option"]').contains('nds-nl').click();
    cy.get('body').type('{esc}');
    cy.contains('button', /next/i).click();

    // Step 2: target filename step renders for nds-nl
    cy.contains('label', /Name of the Target file/i).should('be.visible');
    cy.get('#target-filename-nds-nl').should('be.visible');
  });

  it('allows selecting mixed-case language code shy-Latn in Wiktionary → advances to step 2', () => {
    cy.intercept('GET', '**/api/get_wikitext**', { fixture: 'upload/wikitext-template.json' }).as('getWikiText');
    visitHashRoute('/upload');

    // Step 0: enter a valid URL and advance
    cy.get('#source-url-input').type('https://en.wikipedia.org/wiki/File:Test.jpg');
    cy.contains('button', /next/i).click();

    // Step 1: switch project to Wiktionary and select shy-latn (from shy-Latn in projects.js)
    selectMuiDropdown('Select project', 'Wiktionary');
    cy.get('#language-autocomplete').click().type('shy-latn');
    cy.get('[role="listbox"] [role="option"]').contains('shy-latn').click();
    cy.get('body').type('{esc}');
    cy.contains('button', /next/i).click();

    // Step 2: target filename step renders for shy-latn
    cy.contains('label', /Name of the Target file/i).should('be.visible');
    cy.get('#target-filename-shy-latn').should('be.visible');
  });

  it('preserves compatibility with saved mixed-case preference (nds-NL) → matches option and advances to step 2', () => {
    cy.intercept('GET', '**/api/preference', {
      statusCode: 200,
      body: { success: true, data: { project: 'wikipedia', lang: 'nds-NL', skip_upload_selection: false }, error: [] }
    }).as('getPrefsMixedCase');
    cy.intercept('GET', '**/api/get_wikitext**', { fixture: 'upload/wikitext-template.json' }).as('getWikiText');
    visitHashRoute('/upload');

    // Step 0: enter a valid URL and advance
    cy.get('#source-url-input').type('https://en.wikipedia.org/wiki/File:Test.jpg');
    cy.contains('button', /next/i).click();

    // Step 1: pre-selected chip displays saved preference and filterSelectedOptions matches case-insensitively
    cy.get('.MuiChip-label').should('contain', 'nds-NL');
    cy.get('#language-autocomplete').click().type('nds-nl');
    cy.get('[role="option"]').should('not.exist');
    cy.get('body').type('{esc}');
    cy.contains('button', /next/i).click();

    // Step 2: advances cleanly without validation error
    cy.contains('label', /Name of the Target file/i).should('be.visible');
    cy.get('#target-filename-nds-NL').should('be.visible');
  });

  it('rejects invalid language and project combination (shy-Latn in Wikipedia) → shows toast error', () => {
    cy.intercept('GET', '**/api/preference', {
      statusCode: 200,
      body: { success: true, data: { project: 'wikipedia', lang: 'shy-Latn', skip_upload_selection: false }, error: [] }
    }).as('getPrefsInvalidCombo');
    visitHashRoute('/upload');

    // Step 0: enter a valid URL and advance
    cy.get('#source-url-input').type('https://en.wikipedia.org/wiki/File:Test.jpg');
    cy.contains('button', /next/i).click();

    // Step 1: shy-Latn belongs to Wiktionary, not Wikipedia — validation must reject it
    cy.contains('label', /select project/i).should('be.visible');
    cy.contains('button', /next/i).click();
    cy.contains('Please select a valid project and language').should('be.visible');
    cy.contains('label', /select project/i).should('be.visible');
  });
});
