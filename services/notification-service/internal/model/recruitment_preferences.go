package model

type RecruitmentPreferences struct {
	Applications bool `json:"applications"`
	Interviews   bool `json:"interviews"`
	Offers       bool `json:"offers"`
	Messages     bool `json:"messages"`
	VideoCalls   bool `json:"videoCalls"`
}
