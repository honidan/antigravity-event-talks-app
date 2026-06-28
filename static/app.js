document.addEventListener('DOMContentLoaded', () => {
    // State Variables
    let allUpdates = [];
    let selectedUpdateIds = new Set();
    let currentTheme = localStorage.getItem('theme') || 'dark';
    let activeFilter = 'all';
    let searchQuery = '';

    // DOM Elements
    const body = document.body;
    const themeToggle = document.getElementById('themeToggle');
    const refreshBtn = document.getElementById('refreshBtn');
    const retryBtn = document.getElementById('retryBtn');
    const resetFiltersBtn = document.getElementById('resetFiltersBtn');
    const searchInput = document.getElementById('searchInput');
    const clearSearchBtn = document.getElementById('clearSearchBtn');
    const filterChips = document.querySelectorAll('.filter-chip');
    
    // Status Elements
    const statusText = document.getElementById('statusText');
    
    // View States
    const timelineSkeleton = document.getElementById('timelineSkeleton');
    const timelineContainer = document.getElementById('timelineContainer');
    const errorState = document.getElementById('errorState');
    const errorMessage = document.getElementById('errorMessage');
    const emptyState = document.getElementById('emptyState');
    
    // Floating Action Bar
    const floatingActionBar = document.getElementById('floatingActionBar');
    const selectionCount = document.getElementById('selectionCount');
    const clearSelectionBtn = document.getElementById('clearSelectionBtn');
    const tweetSelectedBtn = document.getElementById('tweetSelectedBtn');
    
    // Twitter Composer Modal
    const tweetModal = document.getElementById('tweetModal');
    const modalTitle = document.getElementById('modalTitle');
    const tweetTextArea = document.getElementById('tweetTextArea');
    const charCounter = document.getElementById('charCounter');
    const tweetPreviewText = document.getElementById('tweetPreviewText');
    const tweetPreviewLink = document.getElementById('tweetPreviewLink');
    const closeModalBtn = document.getElementById('closeModalBtn');
    const copyTweetBtn = document.getElementById('copyTweetBtn');
    const postTweetBtn = document.getElementById('postTweetBtn');

    // --- Theme Setup ---
    function applyTheme(theme) {
        if (theme === 'light') {
            body.classList.remove('dark-theme');
            body.classList.add('light-theme');
            themeToggle.innerHTML = '<i class="fa-solid fa-sun"></i>';
        } else {
            body.classList.remove('light-theme');
            body.classList.add('dark-theme');
            themeToggle.innerHTML = '<i class="fa-solid fa-moon"></i>';
        }
        localStorage.setItem('theme', theme);
    }
    applyTheme(currentTheme);

    themeToggle.addEventListener('click', () => {
        currentTheme = currentTheme === 'dark' ? 'light' : 'dark';
        applyTheme(currentTheme);
    });

    // --- Parsing XML Content into updates ---
    function splitReleaseContent(contentHtml) {
        if (!contentHtml) return [];
        
        const parser = new DOMParser();
        const doc = parser.parseFromString(contentHtml, 'text/html');
        const children = Array.from(doc.body.children);
        
        if (children.length === 0) {
            return [{
                type: 'info',
                typeName: 'Info',
                html: contentHtml,
                text: doc.body.textContent.trim()
            }];
        }
        
        const updates = [];
        let currentUpdate = null;
        
        children.forEach(child => {
            const tagName = child.tagName.toUpperCase();
            if (tagName === 'H3') {
                if (currentUpdate) {
                    updates.push(currentUpdate);
                }
                const typeText = child.textContent.trim();
                let type = 'info';
                if (/feature/i.test(typeText)) type = 'feature';
                else if (/change/i.test(typeText)) type = 'change';
                else if (/deprecation/i.test(typeText)) type = 'deprecation';
                
                currentUpdate = {
                    type: type,
                    typeName: typeText,
                    htmlElements: [],
                    textElements: []
                };
            } else {
                if (!currentUpdate) {
                    // Fallback in case there is content before any H3 tag
                    currentUpdate = {
                        type: 'info',
                        typeName: 'Info',
                        htmlElements: [],
                        textElements: []
                    };
                }
                currentUpdate.htmlElements.push(child.outerHTML);
                currentUpdate.textElements.push(child.textContent.trim());
            }
        });
        
        if (currentUpdate) {
            updates.push(currentUpdate);
        }
        
        return updates.map(u => ({
            type: u.type,
            typeName: u.typeName,
            html: u.htmlElements.join(''),
            text: u.textElements.filter(t => t.length > 0).join('\n')
        }));
    }

    // --- Format Sync Time ---
    function formatLastSyncTime(timestamp) {
        if (!timestamp) return 'Never';
        const date = new Date(timestamp * 1000);
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' ' + date.toLocaleDateString();
    }

    // --- API Fetch ---
    async function fetchReleases(forceRefresh = false) {
        // UI Loading State
        showLoadingState();
        if (forceRefresh) {
            const refreshIcon = refreshBtn.querySelector('.icon-spin-target');
            if (refreshIcon) refreshIcon.classList.add('spinning');
            refreshBtn.disabled = true;
        }

        try {
            const response = await fetch(`/api/releases?refresh=${forceRefresh}`);
            const result = await response.json();
            
            if (!result.success) {
                throw new Error(result.error || 'Unknown server error');
            }

            // Map and parse the Atom feed data into structured list items
            const parsedData = [];
            result.data.forEach(entry => {
                const parts = splitReleaseContent(entry.content);
                parts.forEach((part, index) => {
                    parsedData.push({
                        id: `${entry.id || entry.title}-${index}`,
                        date: entry.title,
                        updatedIso: entry.updated,
                        link: entry.link,
                        type: part.type,
                        typeName: part.typeName,
                        html: part.html,
                        text: part.text
                    });
                });
            });

            allUpdates = parsedData;
            statusText.textContent = `Last synced: ${formatLastSyncTime(result.timestamp)}`;
            
            renderTimeline();
        } catch (err) {
            console.error('Error fetching release notes:', err);
            showErrorState(err.message);
        } finally {
            const refreshIcon = refreshBtn.querySelector('.icon-spin-target');
            if (refreshIcon) refreshIcon.classList.remove('spinning');
            refreshBtn.disabled = false;
        }
    }

    // --- View State Utilities ---
    function showLoadingState() {
        timelineSkeleton.classList.remove('hidden');
        timelineContainer.classList.add('hidden');
        errorState.classList.add('hidden');
        emptyState.classList.add('hidden');
    }

    function showErrorState(msg) {
        timelineSkeleton.classList.add('hidden');
        timelineContainer.classList.add('hidden');
        errorState.classList.remove('hidden');
        emptyState.classList.add('hidden');
        errorMessage.textContent = msg;
    }

    function renderTimeline() {
        timelineSkeleton.classList.add('hidden');
        errorState.classList.add('hidden');
        
        // Filter elements
        const filtered = allUpdates.filter(item => {
            const matchesFilter = activeFilter === 'all' || item.type === activeFilter;
            const matchesSearch = searchQuery === '' || 
                item.typeName.toLowerCase().includes(searchQuery) ||
                item.date.toLowerCase().includes(searchQuery) ||
                item.text.toLowerCase().includes(searchQuery);
            return matchesFilter && matchesSearch;
        });

        if (filtered.length === 0) {
            timelineContainer.classList.add('hidden');
            emptyState.classList.remove('hidden');
            return;
        }

        emptyState.classList.add('hidden');
        timelineContainer.classList.remove('hidden');

        // Group updates by date
        const groups = {};
        filtered.forEach(item => {
            if (!groups[item.date]) {
                groups[item.date] = [];
            }
            groups[item.date].push(item);
        });

        // Generate elements
        timelineContainer.innerHTML = '';
        
        // Dates are processed in feed order (which is descending)
        Object.keys(groups).forEach(date => {
            const dateGroup = document.createElement('div');
            dateGroup.className = 'timeline-date-group';
            
            // Create Date Badge
            const dateBadge = document.createElement('div');
            dateBadge.className = 'timeline-date-badge';
            dateBadge.textContent = date;
            dateGroup.appendChild(dateBadge);

            // Create cards container
            const cardsWrapper = document.createElement('div');
            cardsWrapper.className = 'release-cards-wrapper';

            groups[date].forEach(item => {
                const card = document.createElement('div');
                const isSelected = selectedUpdateIds.has(item.id);
                card.className = `release-update-card${isSelected ? ' selected' : ''}`;
                card.dataset.id = item.id;

                card.innerHTML = `
                    <div class="card-selector-area">
                        <div class="custom-checkbox" aria-label="Select update for tweeting">
                            <i class="fa-solid fa-check"></i>
                        </div>
                    </div>
                    <div class="card-content-area">
                        <div class="card-header-bar">
                            <span class="update-badge ${item.type}">${item.typeName}</span>
                            <div class="card-actions">
                                <button class="btn-card-share" title="Share this update on X" aria-label="Share this update on X">
                                    <i class="fa-brands fa-x-twitter"></i>
                                </button>
                            </div>
                        </div>
                        <div class="update-body">
                            ${item.html}
                        </div>
                    </div>
                `;

                // Single update share click
                const shareBtn = card.querySelector('.btn-card-share');
                shareBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    openComposer([item]);
                });

                // Toggle select on click card (excluding link clicks)
                card.addEventListener('click', (e) => {
                    if (e.target.tagName === 'A' || e.target.closest('a')) {
                        return; // Let normal links work
                    }
                    toggleSelection(item.id);
                });

                cardsWrapper.appendChild(card);
            });

            dateGroup.appendChild(cardsWrapper);
            timelineContainer.appendChild(dateGroup);
        });
    }

    // --- Bulk Selection ---
    function toggleSelection(id) {
        if (selectedUpdateIds.has(id)) {
            selectedUpdateIds.delete(id);
        } else {
            selectedUpdateIds.add(id);
        }
        
        // Update styling on DOM elements directly for instant visual feedback
        const cards = timelineContainer.querySelectorAll(`.release-update-card[data-id="${id}"]`);
        cards.forEach(card => {
            card.classList.toggle('selected', selectedUpdateIds.has(id));
        });

        updateFloatingBar();
    }

    function updateFloatingBar() {
        const count = selectedUpdateIds.size;
        if (count > 0) {
            selectionCount.textContent = count;
            floatingActionBar.classList.add('visible');
        } else {
            floatingActionBar.classList.remove('visible');
        }
    }

    function clearSelection() {
        selectedUpdateIds.clear();
        updateFloatingBar();
        // Remove class from all elements
        const selectedCards = timelineContainer.querySelectorAll('.release-update-card.selected');
        selectedCards.forEach(card => card.classList.remove('selected'));
    }

    clearSelectionBtn.addEventListener('click', clearSelection);

    tweetSelectedBtn.addEventListener('click', () => {
        const selectedItems = allUpdates.filter(u => selectedUpdateIds.has(u.id));
        if (selectedItems.length > 0) {
            openComposer(selectedItems);
        }
    });

    // --- Search & Filters ---
    searchInput.addEventListener('input', (e) => {
        searchQuery = e.target.value.toLowerCase().trim();
        clearSearchBtn.style.display = searchQuery ? 'block' : 'none';
        renderTimeline();
    });

    clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchQuery = '';
        clearSearchBtn.style.display = 'none';
        renderTimeline();
        searchInput.focus();
    });

    filterChips.forEach(chip => {
        chip.addEventListener('click', () => {
            filterChips.forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            activeFilter = chip.dataset.type;
            renderTimeline();
        });
    });

    resetFiltersBtn.addEventListener('click', () => {
        searchInput.value = '';
        searchQuery = '';
        clearSearchBtn.style.display = 'none';
        activeFilter = 'all';
        filterChips.forEach(c => {
            c.classList.toggle('active', c.dataset.type === 'all');
        });
        renderTimeline();
    });

    // --- Composer & Twitter Logic ---
    function openComposer(items) {
        let draftText = '';
        
        if (items.length === 1) {
            const u = items[0];
            const cleanText = u.text.replace(/\s+/g, ' ').trim();
            const header = `📢 BigQuery ${u.typeName} (${u.date}):\n\n`;
            
            // X (Twitter) character limit guideline is 280
            // Subtract spacing and hashtags
            const hashtags = `\n\n#BigQuery #GoogleCloud`;
            const readMore = `\nRead details: ${u.link}`;
            const reservedLength = header.length + readMore.length + hashtags.length;
            const maxExcerptLength = 280 - reservedLength - 10;
            
            let excerpt = cleanText;
            if (excerpt.length > maxExcerptLength) {
                excerpt = excerpt.substring(0, maxExcerptLength) + '...';
            }
            
            draftText = `${header}${excerpt}${readMore}${hashtags}`;
            modalTitle.innerHTML = `<i class="fa-brands fa-x-twitter modal-tweet-icon"></i> <span>Share Update</span>`;
            tweetPreviewLink.classList.remove('hidden');
        } else {
            // Bulk Composer
            const header = `📢 Latest BigQuery Updates Digest:\n\n`;
            const hashtags = `\n#BigQuery #GoogleCloud`;
            
            let body = '';
            items.forEach((u, i) => {
                const cleanText = u.text.replace(/\s+/g, ' ').trim();
                let shortText = cleanText;
                if (shortText.length > 50) shortText = shortText.substring(0, 47) + '...';
                body += `• [${u.typeName}] ${shortText}\n`;
            });
            
            // Try to fit standard length. If it's too long, build a shorter digest
            let combined = `${header}${body}${hashtags}`;
            if (combined.length > 275) {
                body = '';
                // Limit to first 3 items and add count summary
                items.forEach((u, i) => {
                    if (i < 3) {
                        const cleanText = u.text.replace(/\s+/g, ' ').trim();
                        let shortText = cleanText;
                        if (shortText.length > 40) shortText = shortText.substring(0, 37) + '...';
                        body += `• [${u.typeName}] ${shortText}\n`;
                    }
                });
                if (items.length > 3) {
                    body += `• and ${items.length - 3} other updates\n`;
                }
                combined = `${header}${body}${hashtags}`;
            }
            
            draftText = combined;
            modalTitle.innerHTML = `<i class="fa-brands fa-x-twitter modal-tweet-icon"></i> <span>Share Digest (${items.length} updates)</span>`;
            tweetPreviewLink.classList.add('hidden'); // Hide specific link preview since it is bulk
        }

        tweetTextArea.value = draftText;
        updateCharCounter();
        
        // Show modal with animations
        tweetModal.classList.add('visible');
        tweetTextArea.focus();
    }

    function updateCharCounter() {
        const text = tweetTextArea.value;
        const length = text.length;
        charCounter.textContent = `${length} / 280`;
        
        // Live Preview text update
        tweetPreviewText.textContent = text;

        if (length > 280) {
            charCounter.className = 'character-counter danger';
            postTweetBtn.classList.add('btn-disabled'); // Custom styling can handle
        } else if (length > 250) {
            charCounter.className = 'character-counter warning';
            postTweetBtn.classList.remove('btn-disabled');
        } else {
            charCounter.className = 'character-counter';
            postTweetBtn.classList.remove('btn-disabled');
        }
    }

    tweetTextArea.addEventListener('input', updateCharCounter);

    closeModalBtn.addEventListener('click', () => {
        tweetModal.classList.remove('visible');
    });

    // Close on overlay click
    tweetModal.addEventListener('click', (e) => {
        if (e.target === tweetModal) {
            tweetModal.classList.remove('visible');
        }
    });

    // Share action
    postTweetBtn.addEventListener('click', () => {
        const text = tweetTextArea.value;
        const url = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
        tweetModal.classList.remove('visible');
        clearSelection();
    });

    // Copy to clipboard action
    copyTweetBtn.addEventListener('click', async () => {
        const text = tweetTextArea.value;
        try {
            await navigator.clipboard.writeText(text);
            const originalHTML = copyTweetBtn.innerHTML;
            copyTweetBtn.innerHTML = `<i class="fa-solid fa-check"></i> <span>Copied!</span>`;
            copyTweetBtn.disabled = true;
            setTimeout(() => {
                copyTweetBtn.innerHTML = originalHTML;
                copyTweetBtn.disabled = false;
            }, 2000);
        } catch (err) {
            console.error('Failed to copy text: ', err);
            alert('Failed to copy to clipboard.');
        }
    });

    // --- Interactive Action Button ---
    refreshBtn.addEventListener('click', () => {
        fetchReleases(true);
    });

    retryBtn.addEventListener('click', () => {
        fetchReleases(false);
    });

    // Initialize application data
    fetchReleases(false);
});
